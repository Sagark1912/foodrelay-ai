"""One HTTP client setup for every outside service."""
import ssl
from functools import lru_cache

import certifi
import httpx


@lru_cache
def tls() -> ssl.SSLContext:
    """Verify certificates against the operating system's store as well as the bundled one.

    Antivirus and company proxies add their own root certificate to the system store; without it every
    call fails on such machines. Verification itself stays on. Loading the store is slow, so do it once.
    """
    context = ssl.create_default_context()
    context.load_verify_locations(certifi.where())
    return context


def client(timeout: float, **kw) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout, verify=tls(), **kw)
