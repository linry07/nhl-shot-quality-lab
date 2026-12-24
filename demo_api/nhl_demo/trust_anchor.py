"""Immutable tracked manifest trust anchor.

No runtime environment variable can override or bypass this SHA256 digest.
To rotate the manifest or artifacts, update demo_manifest.json and this constant
together via reviewed commit.
"""

PINNED_MANIFEST_SHA256 = "d1ec4dad5c63945afb8007dd1d2290e0e48b012555c44dc57e7f12fdafb944ca"
