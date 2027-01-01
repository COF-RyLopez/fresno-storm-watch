# Storm Field for iPhone (practice)

A field reporting app in Swift for iOS 26 and later. Reports go to a pretend EOC on the same iPhone and nowhere else.
The rules for a report are in [REPORT-RULES.md](../REPORT-RULES.md).

To check it, run the scheme's tests: they send 20 offline reports and walk through each screen.

Open `StormField.xcodeproj` in Xcode 27. To put it on a phone, choose your team under Signing & Capabilities for both targets.
With a free Apple account it stops opening after 7 days and has to be installed again.

- `Model`: the report, storage, signing and sending.
- `Phone`: location and compass, dictation, photo reading, camera and measuring.
- `Views`: the screens, in standard SwiftUI so text size, VoiceOver, contrast and dark mode work.
- `Shared` and `StormFieldWidgets`: the Action button, Control Center button and Lock Screen shift.

The camera, compass, measuring and dictation need a real iPhone. Photo suggestions need iOS 27 and Apple Intelligence; without them only signs are read.
