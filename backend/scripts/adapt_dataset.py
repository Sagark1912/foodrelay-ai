"""Sends the reviewed synthetic dataset to Adaption's Adaptive Data.

    python backend/scripts/adapt_dataset.py                    upload and show the cost; spends nothing
    python backend/scripts/adapt_dataset.py --run --max 5      also run it, if it costs 5 credits or less

It never uploads data from real rescues.
"""
import argparse
import json
import os
import ssl
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from run import read_env, read_windows  # noqa: E402
from adaption import Adaption  # noqa: E402
from foodrelay.net import tls  # noqa: E402
import httpx  # noqa: E402

COLUMNS = {"prompt": "prompt", "completion": "completion", "context": ["context"]}


def trust_windows() -> None:
    """The SDK's uploader opens its own connection. Give it the certificates this computer trusts, antivirus included."""
    path = Path(tempfile.gettempdir()) / "foodrelay-trusted.pem"
    path.write_text("".join(ssl.DER_cert_to_PEM_cert(c) for c in tls().get_ca_certs(binary_form=True)))
    os.environ["SSL_CERT_FILE"] = str(path)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--run", action="store_true")
    p.add_argument("--max", type=float, default=0, help="the most credits to spend")
    a = p.parse_args()
    read_env(ROOT / ".env")
    read_windows()
    if not os.getenv("ADAPTION_API_KEY"):
        sys.exit("ADAPTION_API_KEY is not set.")
    source = ROOT / "datasets/foodrelay_rescue_examples.jsonl"
    rows = [json.loads(x) for x in source.read_text("utf8").splitlines()]
    if not all(r.get("synthetic") for r in rows):
        sys.exit("Stopped: a row isn't marked synthetic.")
    trust_windows()
    client = Adaption(http_client=httpx.Client(verify=tls(), timeout=60))
    dataset = os.getenv("ADAPTION_DATASET_ID") or client.datasets.upload_file(str(source), name="foodrelay-rescue-examples").dataset_id
    print("Dataset:", dataset)
    for _ in range(60):
        s = client.datasets.get_status(dataset)
        if s.status == "failed":
            sys.exit(f"Import failed: {s.error_data.message if s.error_data else 'no reason given'}")
        if s.row_count is not None:
            break
        time.sleep(3)
    cost = client.datasets.adapt(dataset, column_mapping=COLUMNS, estimate=True)
    print(f"{s.row_count} rows. Estimated cost: {cost.estimated_credits_consumed} credits, about {cost.estimated_minutes} minutes.")
    if not a.run:
        print("Nothing was spent. Add --run --max <credits> to run it.")
        return
    if cost.estimated_credits_consumed > a.max:
        sys.exit(f"Stopped: that is more than --max {a.max}.")
    job = client.datasets.adapt(dataset, column_mapping=COLUMNS)
    done = client.datasets.wait_for_completion(job.dataset_id or dataset, timeout=3000)
    print("Finished:", done.status)
    if done.status == "succeeded":
        out = ROOT / "datasets/adapted_examples.jsonl"
        client.datasets.download(job.dataset_id or dataset, file_format="jsonl").write_to_file(out)
        print(f"Saved to {out.relative_to(ROOT)}. Read it through before using it.")


if __name__ == "__main__":
    main()
