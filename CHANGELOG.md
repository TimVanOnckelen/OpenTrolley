# Changelog

## 1.0.0 (2026-12-06)


### Features

* **admin:** web administration interface and retention jobs ([#13](https://github.com/TimVanOnckelen/OpenTrolley/issues/13)) ([e9263d4](https://github.com/TimVanOnckelen/OpenTrolley/commit/e9263d49da9c3130d03726d5c0a327a7bf301efd))
* **auth:** invitations, membership, roles, OIDC linking and admin recovery ([#5](https://github.com/TimVanOnckelen/OpenTrolley/issues/5), [#6](https://github.com/TimVanOnckelen/OpenTrolley/issues/6)) ([71bab4f](https://github.com/TimVanOnckelen/OpenTrolley/commit/71bab4fdcda3d72563e640a10082218ceb609455))
* **backend:** shopping lists, items, quick add, suggestions, categories and activity ([#7](https://github.com/TimVanOnckelen/OpenTrolley/issues/7), [#9](https://github.com/TimVanOnckelen/OpenTrolley/issues/9), [#11](https://github.com/TimVanOnckelen/OpenTrolley/issues/11), [#12](https://github.com/TimVanOnckelen/OpenTrolley/issues/12)) ([9d46b07](https://github.com/TimVanOnckelen/OpenTrolley/commit/9d46b07d01da92eba805f77c6bac6841e71e9efa))
* **catalog:** versioned English/Dutch catalog and original SVG artwork ([#8](https://github.com/TimVanOnckelen/OpenTrolley/issues/8)) ([3194d91](https://github.com/TimVanOnckelen/OpenTrolley/commit/3194d914612743c7c82ec16cbb39f79a09014667))
* implement the OpenTrolley MVP backlog (M0–M4) ([aa52c84](https://github.com/TimVanOnckelen/OpenTrolley/commit/aa52c8409b9de069c5d963ed308d1a9124d4bd1f))
* **mobile:** Expo foundation with secure multi-server profiles ([#18](https://github.com/TimVanOnckelen/OpenTrolley/issues/18)) ([31c399f](https://github.com/TimVanOnckelen/OpenTrolley/commit/31c399f772d8669a26146e7307a0dccdec776386))
* **mobile:** Expo push registration, notification preferences and build profiles ([#22](https://github.com/TimVanOnckelen/OpenTrolley/issues/22)) ([cc3784a](https://github.com/TimVanOnckelen/OpenTrolley/commit/cc3784a1fdcf49a669af782feaa0338f3d3f99f8))
* **mobile:** lists, quick add and shopping interactions ([#19](https://github.com/TimVanOnckelen/OpenTrolley/issues/19)) ([6870b50](https://github.com/TimVanOnckelen/OpenTrolley/commit/6870b50dda46f7fd7b7562fbac4ad184a4dc7739))
* **mobile:** offline synchronization and reconnect handling ([#20](https://github.com/TimVanOnckelen/OpenTrolley/issues/20)) ([7430c1c](https://github.com/TimVanOnckelen/OpenTrolley/commit/7430c1c43582338f605d4256d7ac9f50a97910e7))
* **security:** authorization matrix, privacy checks and hardening pass ([#25](https://github.com/TimVanOnckelen/OpenTrolley/issues/25)) ([11e18a8](https://github.com/TimVanOnckelen/OpenTrolley/commit/11e18a863104447c1db451ee36657922de74781d))
* **ui:** design system and accessible application shells ([#3](https://github.com/TimVanOnckelen/OpenTrolley/issues/3)) ([75c7b86](https://github.com/TimVanOnckelen/OpenTrolley/commit/75c7b86ae34414509dd7d552b0393943c21b5eaa))
* validate accessibility, localization and release-profile performance ([#26](https://github.com/TimVanOnckelen/OpenTrolley/issues/26)) ([f6e2498](https://github.com/TimVanOnckelen/OpenTrolley/commit/f6e2498dd12dfc891b0db299556225a60b4b09c3))
* **web:** durable offline storage, mutation outbox and realtime sync for the PWA ([#15](https://github.com/TimVanOnckelen/OpenTrolley/issues/15)) ([0819891](https://github.com/TimVanOnckelen/OpenTrolley/commit/08198919e3d65dbadb31ae0f1256eb7cb6ca1176))
* **web:** PWA planning, item management, categories, shopping mode and activity ([#10](https://github.com/TimVanOnckelen/OpenTrolley/issues/10), [#11](https://github.com/TimVanOnckelen/OpenTrolley/issues/11), [#12](https://github.com/TimVanOnckelen/OpenTrolley/issues/12)) ([7a728ef](https://github.com/TimVanOnckelen/OpenTrolley/commit/7a728ef82b41828e5b2927ab70c422afe0a4a11f))


### Bug Fixes

* address review findings for accessibility and performance work ([524d89d](https://github.com/TimVanOnckelen/OpenTrolley/commit/524d89df019d71a0a9dcdc470239827f02caf8ba))
* **admin:** address review findings for [#13](https://github.com/TimVanOnckelen/OpenTrolley/issues/13) ([5bedc74](https://github.com/TimVanOnckelen/OpenTrolley/commit/5bedc7438d362b69337f8266a4aaf2dc306b19ae))
* **auth:** address review findings for [#5](https://github.com/TimVanOnckelen/OpenTrolley/issues/5) and [#6](https://github.com/TimVanOnckelen/OpenTrolley/issues/6) ([bdfde6f](https://github.com/TimVanOnckelen/OpenTrolley/commit/bdfde6f05a308ce766f8cbe68ba84c2ed3df7e09))
* **backend:** address review findings for backup, restore and observability ([92c3cd6](https://github.com/TimVanOnckelen/OpenTrolley/commit/92c3cd685c72964a1bec0c6ec5901c594cd1f08d))
* **backend:** address security review findings for [#2](https://github.com/TimVanOnckelen/OpenTrolley/issues/2) and [#4](https://github.com/TimVanOnckelen/OpenTrolley/issues/4) ([037b2fb](https://github.com/TimVanOnckelen/OpenTrolley/commit/037b2fbd280f155010cfde3b7c2815aec63fc750))
* **catalog:** address review findings ([a267251](https://github.com/TimVanOnckelen/OpenTrolley/commit/a26725124175b1f67cb6442826355b9f83128e71))
* **ci:** address review findings for release gates ([9665426](https://github.com/TimVanOnckelen/OpenTrolley/commit/9665426fa1953d538425509bbf74202303fdc739))
* **mobile:** address review findings for [#19](https://github.com/TimVanOnckelen/OpenTrolley/issues/19) ([3440349](https://github.com/TimVanOnckelen/OpenTrolley/commit/3440349fbc344a2492fc2e4f4b2d2367dcee8f45))
* **mobile:** bind replicas to users and address review findings for [#20](https://github.com/TimVanOnckelen/OpenTrolley/issues/20) ([026bdd7](https://github.com/TimVanOnckelen/OpenTrolley/commit/026bdd7911936a5cd9ba43e2717c660f11b381d5))
* **mobile:** disambiguate push taps by server and address review findings for [#22](https://github.com/TimVanOnckelen/OpenTrolley/issues/22) ([2233dc0](https://github.com/TimVanOnckelen/OpenTrolley/commit/2233dc0d70d906122eb379ddeb5348a2aeda5721))
* **mobile:** integrate with auth contract and native tokens; review fixes ([a237564](https://github.com/TimVanOnckelen/OpenTrolley/commit/a237564aee4acb5e022b79a535e66b2ee2ea5a5c))
* **notifications:** restrict push endpoints, harden delivery worker and registration cleanup ([4aa6258](https://github.com/TimVanOnckelen/OpenTrolley/commit/4aa62586c71eab4dccf546eab1b685237df7c4bb))
* **sync:** keep clamped device stamps strictly increasing and skip closed WebSocket attaches ([79c9cc6](https://github.com/TimVanOnckelen/OpenTrolley/commit/79c9cc67f747c8da3705f95ca9f8ebe71e6dd848))
* **ui:** address review findings ([e92570c](https://github.com/TimVanOnckelen/OpenTrolley/commit/e92570c0d280c20eb90b95fddec9de9ea4be54b4))
* unblock the first release and make CI on main green ([c4813e1](https://github.com/TimVanOnckelen/OpenTrolley/commit/c4813e172078653c4ef839dbea7652e8bece7c24))
* unblock the first release and make CI on main green ([a8b14fb](https://github.com/TimVanOnckelen/OpenTrolley/commit/a8b14fb7dc207907b9fd377efd25c68f302c095b))
* **web:** harden offline sync and add cross-client convergence tests ([#15](https://github.com/TimVanOnckelen/OpenTrolley/issues/15), [#17](https://github.com/TimVanOnckelen/OpenTrolley/issues/17)) ([cdf4783](https://github.com/TimVanOnckelen/OpenTrolley/commit/cdf47839f359b4cb8b12ae17f7177336f0d092e3))
* **web:** integrate auth pages and address review findings ([e2086bb](https://github.com/TimVanOnckelen/OpenTrolley/commit/e2086bba69aeea2a9d615c8bff2709ad4d5101d8))
