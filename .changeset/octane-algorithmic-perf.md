---
'octane': patch
---

Avoid repeatedly checking equivalent module helper calls in Strong mode and
generating progressively longer temporary names when compiling plain modules
with many memo hooks. Server rendering now records resource changes as they
happen so that each component can checkpoint styles and head hints without
copying all resources seen so far.
