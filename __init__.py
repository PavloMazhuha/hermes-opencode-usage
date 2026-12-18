"""OpenCode Go usage — agent half of the ``opencode-usage`` plugin.

The feature is the dashboard extension in ``dashboard/``: ``manifest.json`` +
``plugin_api.py`` (mounted at ``/api/plugins/opencode-usage/usage`` by the Hermes
web server) plus the desktop half in ``desktop/plugin.js`` (status-bar chip and
usage page in the Hermes desktop app). ``register()`` exists so the standard
plugin loader surface is present; it registers no tools or hooks.
"""

from __future__ import annotations


def register(ctx) -> None:  # noqa: ARG001 — nothing to register beyond the dashboard API
    return None
