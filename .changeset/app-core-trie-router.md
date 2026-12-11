---
'@octanejs/app-core': patch
---

Index static routes with a `Map` and dynamic routes with a zero-closure segment trie in the server router.

Route dispatch now resolves static paths in $O(1)$ and dynamic paths by segment depth instead of scanning every registered route linearly, while preserving `(specificity desc, registration order asc)` precedence and fallback handling for non-terminal catch-alls and empty-segment edge cases.
