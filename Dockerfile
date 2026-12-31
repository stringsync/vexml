# Built from the mirror root as its context: `docker build -f Dockerfile .`.
# Pinned to the installed playwright version so the bundled Chromium matches.
# This image is the source of pixel determinism: same OS, fonts, and browser build as CI.
FROM mcr.microsoft.com/playwright:v1.61.1-jammy

# Bake the text font vexml renders with (Source Sans 3) into the image as a system font.
# The app otherwise loads it asynchronously from the Google Fonts CDN, and under parallel
# tests that async load raced the layout: text measured with fallback metrics settled into
# a wrong-but-stable layout, off by hundreds of px. A system font is available
# synchronously at layout time, so renders are deterministic and the container needs no
# network. Bravura is not baked in: vexml loads its shipped woff2 itself and awaits it, and
# a system copy would hide a broken load. Copied early (before the source) so this layer
# caches until the font files themselves change.
COPY packages/vex/fonts/SourceSans3-Light.ttf packages/vex/fonts/SourceSans3-Regular.ttf \
	packages/vex/fonts/SourceSans3-SemiBold.ttf /usr/share/fonts/truetype/vexml/
RUN fc-cache -f

# Bun, copied from its official image (no curl install needed).
COPY --from=oven/bun:1 /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /app/vexml
# bun resolves `workspace:*` from the manifests, so every workspace package's
# package.json has to land before the install, whichever project it is in; they are
# listed one by one to keep this layer cached until a manifest actually changes.
# --filter then installs only vexml's packages and what they depend on.
COPY package.json bunfig.toml ./
COPY packages/core/package.json packages/core/
COPY packages/benchmarks/package.json packages/benchmarks/
COPY packages/integration/package.json packages/integration/
COPY packages/renderer/package.json packages/renderer/
COPY packages/site/package.json packages/site/
COPY packages/vex/package.json packages/vex/
COPY packages/vexml/package.json packages/vexml/
RUN --mount=type=cache,id=vexml-bun-cache,target=/root/.bun/install/cache \
	bun install

# Source is bind-mounted read-only by `vex test` at run time (with anonymous
# volumes preserving each package's installed node_modules and read-write mounts
# for __screenshots__, __diffs__, and __marks__), so source edits reuse this image.
# Tests run from /app/vexml, where bunfig.toml preloads the integration setup.
# No dir: bun discovers all *.test.ts (unit + integration), skipping node_modules.
# ENTRYPOINT (not CMD) so `docker run vexml-tests <args>` appends to bun test.
WORKDIR /app/vexml
ENTRYPOINT ["bun", "test"]
