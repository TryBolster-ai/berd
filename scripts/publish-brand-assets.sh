#!/usr/bin/env bash
# Hands Bolster's licensed fonts and icons to the automatic release.
#
# This repository is public, so they are not in it, and a release built by GitHub
# used to show Inter and the free icons. They go into an image next to HQ's own in
# the company's private registry, which the release can already read.
#
# Run it with `pnpm brand:publish` after adding a name to brand-icons.json. The
# release stops when an icon is missing, see check-brand-assets.mjs. Needs what
# `pnpm brand:assets` needs, Docker, and an AWS sign-in that may push images.
set -euo pipefail
cd "$(dirname "$0")/.."

registry="629758629040.dkr.ecr.us-east-1.amazonaws.com"

node ./scripts/stage-brand-assets.mjs
node ./scripts/check-brand-assets.mjs
aws ecr get-login-password --region us-east-1 |
  docker login --username AWS --password-stdin "$registry"
docker buildx build --platform linux/amd64 --provenance=false --push \
  -f scripts/brand-assets.Dockerfile -t "$registry/bolster-hq:brand-assets" .
