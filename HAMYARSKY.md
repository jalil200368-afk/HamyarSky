# HamyarSky — experimental Windows fork

Based on [Opensky 0.9.2](https://github.com/saadkamal/opensky), licensed under the original MIT license. Original copyright and credits remain in LICENSE and upstream documentation.

This independent experimental fork retries observation of transient named controls, not actual clicks. It still stops when the active window or uniquely identified target is unsafe. Windows Chrome resolution checks installed paths. The local Qwen3-VL 2B model is retained; inference uses one parallel request and at most four threads. This is not a hard memory cap; real resource use needs measurement.

The installer has its own identity and upstream automatic updates are disabled. Original interface labels may still say Opensky. Builds from the manual [HamyarSky Windows build](https://github.com/jalil200368-afk/HamyarSky/actions) are unsigned experimental artifacts and include a SHA-256 checksum. Do not disable Windows security protections to install them. Real desktop tests remain necessary before using this fork for sensitive tasks.

The inherited README describes the upstream project, including its signed releases. Its download links are not HamyarSky downloads.
