# Only the licensed fonts and icons, for a private registry. See
# scripts/publish-brand-assets.sh.
FROM scratch
COPY public/assets/fonts/cera-pro /brand/public/assets/fonts/cera-pro
COPY src/features/bolster-hq/brand-icons.generated.json /brand/src/features/bolster-hq/brand-icons.generated.json
