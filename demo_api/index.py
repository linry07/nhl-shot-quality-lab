"""Vercel Services ASGI entrypoint for the self-contained demo API."""

from nhl_demo.app import create_demo_app

app = create_demo_app()
