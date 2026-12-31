"""Turns what a donor says, in English, Hindi or Kannada, into a donation form. Never fills in a guess."""
from __future__ import annotations

import json
import re
from typing import Any, Optional

from .llm import Brain, NoModel
from .models import hhmm

FIELDS = ["item", "meals", "veg", "prepared_at", "storage", "temp_c", "unserved", "packed", "away_from_waste", "allergens"]
YES_NO = {"veg", "unserved", "packed", "away_from_waste"}
ALLERGENS = ["nuts", "milk", "gluten", "egg", "soy"]

QUESTIONS = {
    "item": ("What food is it?", "कौन सा खाना है?", "ಯಾವ ಆಹಾರ ಇದೆ?"),
    "meals": ("About how many meals are left?", "लगभग कितने लोगों का खाना बचा है?", "ಸುಮಾರು ಎಷ್ಟು ಜನರಿಗೆ ಆಗುವಷ್ಟು ಊಟ ಉಳಿದಿದೆ?"),
    "veg": ("Is it vegetarian?", "क्या यह शाकाहारी है?", "ಇದು ಸಸ್ಯಾಹಾರವೇ?"),
    "prepared_at": ("What time was it cooked?", "यह कितने बजे पकाया गया था?", "ಇದನ್ನು ಎಷ್ಟು ಗಂಟೆಗೆ ಬೇಯಿಸಲಾಯಿತು?"),
    "storage": ("Is it being kept hot, in a fridge, or at room temperature?", "इसे गर्म रखा है, फ्रिज में, या बाहर?", "ಅದನ್ನು ಬಿಸಿಯಾಗಿ ಇಟ್ಟಿದ್ದೀರಾ, ಫ್ರಿಜ್‌ನಲ್ಲೋ, ಅಥವಾ ಹೊರಗೋ?"),
    "temp_c": ("What temperature is it now? Use a food thermometer.", "अभी इसका तापमान कितना है? थर्मामीटर से नापें।", "ಈಗ ಅದರ ಉಷ್ಣಾಂಶ ಎಷ್ಟು? ಥರ್ಮಾಮೀಟರ್‌ನಿಂದ ಅಳೆಯಿರಿ."),
    "unserved": ("Was it kept apart from the food served to guests?", "क्या इसे मेहमानों को परोसे गए खाने से अलग रखा गया था?", "ಅತಿಥಿಗಳಿಗೆ ಬಡಿಸಿದ ಊಟದಿಂದ ಇದನ್ನು ಬೇರೆಯಾಗಿ ಇಟ್ಟಿದ್ದೀರಾ?"),
    "packed": ("Is it in clean, covered containers?", "क्या यह साफ़, ढके हुए बर्तनों में है?", "ಇದು ಶುಚಿಯಾದ, ಮುಚ್ಚಿದ ಪಾತ್ರೆಗಳಲ್ಲಿದೆಯೇ?"),
    "away_from_waste": ("Is it stored away from waste?", "क्या इसे कचरे से दूर रखा है?", "ಇದನ್ನು ಕಸದಿಂದ ದೂರ ಇಟ್ಟಿದ್ದೀರಾ?"),
    "allergens": ("Does it contain nuts, milk, gluten, egg or soy?", "क्या इसमें मेवे, दूध, गेहूँ, अंडा या सोया है?", "ಇದರಲ್ಲಿ ಗೋಡಂಬಿ, ಹಾಲು, ಗೋಧಿ, ಮೊಟ್ಟೆ ಅಥವಾ ಸೋಯಾ ಇದೆಯೇ?"),
}
DONE = ("That's everything. Check the answers, then send it for the safety sign-off.",
        "सब जानकारी मिल गई। जवाब देख लें, फिर सुरक्षा जाँच के लिए भेजें।",
        "ಎಲ್ಲಾ ಮಾಹಿತಿ ಸಿಕ್ಕಿದೆ. ಉತ್ತರಗಳನ್ನು ಪರಿಶೀಲಿಸಿ, ನಂತರ ಸುರಕ್ಷತಾ ಪರಿಶೀಲನೆಗೆ ಕಳುಹಿಸಿ.")
LANG = {"en": 0, "hi": 1, "kn": 2}

YES = r"\b(yes|yeah|yep|haan|haa|ha|ji|houdu|howdu|correct|right)\b|हाँ|हां|जी|हो(?!त)|ಹೌದು|ಹೂಂ|ஆம்|ஆமா|సరే|అవును|ఔను|അതെ|ഉണ്ട്|হ্যাঁ|জি"
NO = r"\b(no|nope|not|nahi|nahin|illa|none|nothing)\b|नहीं|नही|नाही|ಇಲ್ಲ|ಅಲ್ಲ|இல்லை|కాదు|లేదు|ഇല്ല|അല്ല|না(?!ম)|নয়|নেই"
DISHES = [(r"pulao|pulav|palav|पुलाव|ಪಲಾವ್|ಪುಲಾವ್|புலாவ்|పులావ్|പുലാവ്|পোলাও|পুলাও", "Vegetable pulao"), (r"bisi ?bele|ಬಿಸಿ ?ಬೇಳೆ", "Bisi bele bath"),
          (r"curd rice|mosaranna|दही चावल|दही भात|ಮೊಸರನ್ನ|தயிர் சாதம்|పెరుగన్నం|തൈര്|দই ভাত", "Curd rice"), (r"sambar|सांभर|सांबार|ಸಾಂಬಾರ್|சாம்பார்|సాంబార్|സാമ്പാർ|সাম্বার", "Rice and sambar"),
          (r"chapati|chapathi|roti|चपाती|रोटी|ಚಪಾತಿ", "Chapati and curry"), (r"idli|इडली|ಇಡ್ಲಿ|இட்லி|ఇడ్లీ|ഇഡ്ഡലി|ഇഡ്‌ലി|ইডলি", "Idli"),
          (r"biryani|biriyani|बिरयानी|बिर्याणी|ಬಿರಿಯಾನಿ|பிரியாணி|బిర్యానీ|ബിരിയാണി|বিরিয়ানি", "Biryani"), (r"upma|uppittu|उपमा|ಉಪ್ಪಿಟ್ಟು", "Upma"), (r"puliyogare|ಪುಳಿಯೋಗರೆ", "Puliyogare")]
UNITS = r"meals?|servings?|plates?|people|persons?|portions?|packets?|लोगों|लोग|प्लेट|थाली|भोजन|जेवण|जण|ಊಟ|ಜನ|ಪ್ಲೇಟ್|தட்டு|சாப்பாடு|பேர்|ప్లేట్|భోజన|మంది|പ്ലേറ്റ്|ഊണ്|പേർ|প্লেট|জন"

TOOL = {"type": "function", "function": {"name": "extract_donation", "description": "Record only what the donor actually said.",
        "parameters": {"type": "object", "required": [], "properties": {
            "item": {"type": "string", "description": "dish name in English"}, "meals": {"type": "integer", "description": "how many people it feeds; a count of pieces, like 90 chapatis, is not this"}, "veg": {"type": "boolean"},
            "prepared_at": {"type": "string", "description": "when it was cooked, as 24-hour HH:MM; not when it was stored, chilled or packed"},
            "storage": {"type": "string", "enum": ["hot", "chilled", "ambient"]}, "temp_c": {"type": "number"},
            "unserved": {"type": "boolean", "description": "true if never served to guests"},
            "packed": {"type": "boolean", "description": "in clean covered containers"}, "away_from_waste": {"type": "boolean"},
            "allergens": {"type": "array", "items": {"type": "string", "enum": ALLERGENS}, "description": "empty list only if the donor said there are none"}}}}}
SYSTEM = ("You fill a food donation form from a donor's words in any Indian language, English or a mix. Call extract_donation. "
          "Include a field only if the donor said it. Leave out everything else: a wrong guess could make people ill.")


def digits(text: str) -> str:
    """Any Indian script's numerals as ordinary digits: Devanagari, Bengali, Tamil, Telugu, Kannada, Malayalam."""
    return text.translate({start + i: str(i) for start in (0x0966, 0x09E6, 0x0BE6, 0x0C66, 0x0CE6, 0x0D66) for i in range(10)})


def lang_index(language: str) -> int:
    return LANG.get(language[:2], 0)


def clock_time(text: str) -> Optional[int]:
    m = re.search(r"\b(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m|p\.?m)\b", text, re.I) or re.search(r"\b(\d{1,2})[:.](\d{2})\b", text)
    word = ""
    if not m:
        m = re.search(r"(सुबह|दोपहर|दुपारी|सकाळी|शाम|ಬೆಳಿಗ್ಗೆ|ಮಧ್ಯಾಹ್ನ|ಸಂಜೆ|மதியம்|காலை|மாலை|మధ్యాహ్నం|ఉదయం|సాయంత్రం|ഉച്ചയ്ക്ക്|രാവിലെ|വൈകിട്ട്|দুপুর|সকাল|বিকেল)?\s*(\d{1,2})\s*(?:बजे|वाजता|ಗಂಟೆ|மணி|గంట|മണി|টা|o'?clock)", text)
        if not m:
            return None
        word, hour, minute, half = m.group(1) or "", int(m.group(2)), 0, ""
    else:
        hour, minute = int(m.group(1)), int(m.group(2) or 0)
        half = (m.group(3) or "").lower()[:1] if m.lastindex and m.lastindex >= 3 else ""
    if hour > 23 or minute > 59:
        return None
    noon = word in ("दोपहर", "दुपारी", "ಮಧ್ಯಾಹ್ನ", "மதியம்", "మధ్యాహ్నం", "ഉച്ചയ്ക്ക്", "দুপুর")
    if half == "p" or noon or word in ("शाम", "ಸಂಜೆ", "மாலை", "సాయంత్రం", "വൈകിട്ട്", "বিকেল"):
        hour = 11 if noon and hour == 11 else hour % 12 + 12
    elif half == "a":
        hour %= 12
    return hour * 60 + minute


def by_rules(text: str, asking: str = "") -> dict[str, Any]:
    """Plain pattern matching: enough for short answers, and for whole sentences when no AI is available."""
    t = digits(text).lower()
    out: dict[str, Any] = {}
    yes, no = bool(re.search(YES, t)), bool(re.search(NO, t))
    if asking in YES_NO and yes != no:
        out[asking] = yes
    for pattern, name in DISHES:
        if re.search(pattern, t):
            out["item"] = name
            break
    if m := re.search(rf"(\d{{1,4}})\s*(?:\w+\s+){{0,2}}?(?:{UNITS})", t):
        out["meals"] = int(m.group(1))
    elif asking == "meals" and (m := re.search(r"\d{1,4}", t)):
        out["meals"] = int(m.group())
    if m := re.search(r"(\d{1,3}(?:\.\d)?)\s*(?:°|degrees?|डिग्री|अंश|ಡಿಗ್ರಿ|டிகிரி|డిగ్రీ|ഡിഗ്രി|ডিগ্রি)", t):
        out["temp_c"] = float(m.group(1))
    elif asking == "temp_c" and (m := re.search(r"\d{1,3}(?:\.\d)?", t)):
        out["temp_c"] = float(m.group())
    if (at := clock_time(t)) is not None:
        out["prepared_at"] = at
    if re.search(r"fridge|refrigerat|chilled|फ्रिज|फ्रीज|ಫ್ರಿಜ್|ஃப்ரிட்ஜ்|ఫ్రిజ్|ഫ്രിഡ്ജ്|ফ্রিজ", t):
        out["storage"] = "chilled"
    elif re.search(r"\bhot\b|\bwarm|heated|गर्म|गरम|ಬಿಸಿ(?! ?ಬೇಳೆ)|சூடா|వేడి|ചൂട|গরম", t):
        out["storage"] = "hot"
    elif re.search(r"room temp|outside|बाहर|बाहेर|ಹೊರಗ|வெளிய|బయట|പുറത്ത|বাইরে", t):
        out["storage"] = "ambient"
    if re.search(r"non[- ]?veg|chicken|mutton|fish|मांसाहारी|चिकन|ಮಾಂಸ|ಚಿಕನ್|அசைவ|சிக்கன்|మాంసాహార|చికెన్|മാംസാഹാര|ചിക്കൻ|আমিষ|চিকেন", t):
        out["veg"] = False
    elif re.search(r"\bveg|शाकाहारी|ಸಸ್ಯಾಹಾರ|ವೆಜ್|சைவம்|శాకాహార|സസ്യാഹാര|নিরামিষ", t):
        out["veg"] = True
    names = [a for a, p in (("nuts", r"\bnuts?\b|cashew|peanut|almond|मेवे|सुकामेवा|काजू|ಗೋಡಂಬಿ|முந்திரி|கொட்டை|జీడి|గింజ|അണ്ടിപ്പരിപ്പ്|বাদাম|কাজু"), ("milk", r"\bmilk|curd|ghee|paneer|butter|दूध|दही|घी|ಹಾಲು|ತುಪ್ಪ|ಮೊಸರು"),
                            ("gluten", r"gluten|wheat|maida|गेहूँ|ಗೋಧಿ"), ("egg", r"\begg|अंडा|ಮೊಟ್ಟೆ"), ("soy", r"\bsoy|सोया|ಸೋಯಾ")) if re.search(p, t)]
    if asking == "allergens":
        if no and not re.search(r"\bbut\b|only|लेकिन|ಮಾತ್ರ", t):
            out["allergens"] = []
        elif names:
            out["allergens"] = names
    elif names and re.search(r"contain|allerg|has |have |with ", t):
        out["allergens"] = names
    return out


def clean(raw: dict, text: str) -> dict[str, Any]:
    """Keep only usable values from the AI. A temperature must be a number the donor really said."""
    out: dict[str, Any] = {}
    said = set(re.findall(r"\d+(?:\.\d+)?", digits(text)))
    if isinstance(raw.get("item"), str) and raw["item"].strip():
        out["item"] = raw["item"].strip()[:60].capitalize()
    if isinstance(raw.get("meals"), int) and 0 < raw["meals"] <= 5000:
        out["meals"] = raw["meals"]
    for k in YES_NO:
        if isinstance(raw.get(k), bool):
            out[k] = raw[k]
    if raw.get("storage") in ("hot", "chilled", "ambient"):
        out["storage"] = raw["storage"]
    if isinstance(raw.get("temp_c"), (int, float)) and any(float(s) == float(raw["temp_c"]) for s in said):
        out["temp_c"] = float(raw["temp_c"])
    if isinstance(raw.get("prepared_at"), str) and (m := re.fullmatch(r"(\d{1,2}):(\d{2})", raw["prepared_at"].strip())):
        if int(m[1]) < 24 and int(m[2]) < 60:
            out["prepared_at"] = int(m[1]) * 60 + int(m[2])
    if isinstance(raw.get("allergens"), list):
        out["allergens"] = [a for a in raw["allergens"] if a in ALLERGENS]
    return out


def heard(found: dict, text: str) -> dict:
    """The AI may not turn silence into "contains no allergens". The donor has to have said no to something."""
    if found.get("allergens") == [] and not re.search(NO + r"|without|free from|बिना|ಇಲ್ಲದ|வேண்டாம்|లేకుండా|ഇല്ലാത്ത|ছাড়া", digits(text).lower()):
        found.pop("allergens")
    if str(found.get("item", "")).lower() in ("food", "meal", "meals", "leftovers", "leftover food", "unknown"):
        found.pop("item")  # not a dish, so ask which one
    return found


def missing(draft: dict) -> list[str]:
    need = [f for f in FIELDS if draft.get(f) is None]
    if draft.get("storage") == "ambient" and "temp_c" in need:
        need.remove("temp_c")
    return need


async def extract(brain: Brain, text: str, language: str, draft: dict, asking: str, clock: float) -> dict:
    text = text.strip()[:600]
    found, by, model, provider = by_rules(text, asking), "rules", "", ""
    short = asking and asking in found and len(text.split()) <= 4
    if text and not short and brain.models:
        try:
            reply, model = await brain.chat(
                [{"role": "system", "content": SYSTEM},
                 {"role": "user", "content": f"Time now {hhmm(clock)}. Last question: {QUESTIONS.get(asking, ('none',))[0]}\nDonor: {text}"}],
                [TOOL], {"type": "function", "function": {"name": "extract_donation"}}, 400, purpose="donation")
            provider = brain.provider(model) if hasattr(brain, "provider") else ""
            calls = reply.get("tool_calls") or []
            raw = json.loads(calls[0]["function"]["arguments"]) if calls else {}
            if calls and asking != "prepared_at":  # the rules take any time for the cooking time; the AI knows "in the fridge since 3" is not
                found.pop("prepared_at", None)
            found, by = {**found, **heard(clean(raw if isinstance(raw, dict) else {}, text), text)}, "model"
        except (NoModel, ValueError):
            pass
    draft = {**{k: v for k, v in draft.items() if k in FIELDS}, **found}
    gaps = missing(draft)
    i = lang_index(language)
    return {"draft": draft, "found": list(found), "missing": gaps, "asking": gaps[0] if gaps else "",
            "question": QUESTIONS[gaps[0]][i] if gaps else DONE[i], "by": by, "model": model, "provider": provider}
