# Bevatel responsive layout
Base: bevatel_mobile(2).zip plus incoming UI ownership and call transition fixes.
ADD lib/core/responsive/app_breakpoints.dart and responsive_content.dart.
REPLACE the four other Dart files at their existing paths.
No dependencies, backend, native call or SIP changes.
600 logical pixels: rail; 1200: extended rail; dashboard split at 760 content pixels.
Inbox/history retain existing list behavior; conversation detail remains a separate route.
Login, permission and incoming call screens already have width constraints and remain unchanged.
Run flutter pub get, flutter analyze, flutter run. Test phone/tablet portrait and landscape, rotation during calls, native answer/reject, notification navigation, keyboard, dark theme and message sending. Flutter SDK not available in build environment; runtime and analyzer checks must be performed locally.
