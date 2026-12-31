"""Every sentence people see is a template with named gaps, so the website can show it in any language.

The server always writes English. The website recognises the template, translates it, and fills the gaps
again (frontend/src/i18n). tests/test_languages.py checks that no sentence is missing from the word list.
"""


def english(template: str, **gaps) -> str:
    """For the few messages that only the AI, or a rare race between two screens, ever sees."""
    return m(template, **gaps)


def m(template: str, **gaps) -> str:
    return template.format(**gaps) if gaps else template
