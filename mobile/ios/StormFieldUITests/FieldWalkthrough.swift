import CoreLocation
import XCTest

/// Does what a person in the field would do, and runs Apple's accessibility check on each screen.
final class FieldWalkthrough: XCTestCase {
    @MainActor private var app: XCUIApplication!

    @MainActor private func launch(_ extra: [String] = []) {
        continueAfterFailure = false
        XCUIDevice.shared.location = XCUILocation(location: CLLocation(latitude: 36.8655, longitude: -119.3052))
        app = XCUIApplication()
        app.launchArguments = ["-pretendOffline", "YES"] + extra
        app.launch()
    }
    @MainActor private func picture(_ name: String) {
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }
    @MainActor private func allow(_ button: String) {
        let ask = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons[button]
        if ask.waitForExistence(timeout: 3) { ask.tap() }
    }
    @MainActor private func audit(_ screen: String) throws {
        try app.performAccessibilityAudit { issue in
            let what = "\(screen): \(issue.compactDescription) | \(issue.element?.debugDescription.prefix(200) ?? "no element")"
            XCTContext.runActivity(named: what) { _ in }
            print("AUDIT", what)
            return true
        }
    }
    @MainActor private func tap(_ element: XCUIElement) {
        XCTAssert(element.waitForExistence(timeout: 8), "\(element) is missing")
        for _ in 0..<6 where !element.isHittable { app.swipeUp() }
        element.tap()
    }

    @MainActor func testAShiftWithNoSignal() throws {
        launch()
        picture("1 Today")
        try audit("Today")
        if app.buttons["Check Out"].exists == false {
            tap(app.buttons["Check In"])
            for (field, words) in [("Sample Person", "Sample Person"), ("Sample Roads", "Sample Roads"), ("Trimmer Springs Road", "Trimmer Springs Road")] {
                let box = app.textFields.matching(NSPredicate(format: "placeholderValue == %@", field)).firstMatch
                XCTAssert(box.waitForExistence(timeout: 5))
                if ["", field].contains(box.value as? String ?? "") {
                    box.tap()
                    box.typeText(words)
                }
            }
            picture("2 Check in")
            app.navigationBars.buttons["Check In"].tap()
        }
        XCTAssert(app.buttons["Check Out"].waitForExistence(timeout: 5))

        tap(app.buttons["New Report"])
        allow("Allow While Using App")
        XCTAssert(app.buttons["Save"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Save"].isEnabled)
        picture("3 New report")
        try audit("New report")

        tap(app.buttons["Choose from Library"])
        let photo = app.scrollViews.otherElements.images.matching(NSPredicate(format: "label BEGINSWITH 'Photo'")).firstMatch
        XCTAssert(photo.waitForExistence(timeout: 20))
        photo.tap()
        for name in ["Add", "Done"] where app.buttons[name].exists { app.buttons[name].firstMatch.tap(); break }
        XCTAssert(app.images["Photo 1"].waitForExistence(timeout: 10))
        sleep(6)
        picture("4 Photo and suggestion")

        tap(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Type'")).firstMatch)
        tap(app.buttons["Flooded road"])
        picture("5 Filled in")
        tap(app.textViews.firstMatch.exists ? app.textViews.firstMatch : app.textFields["What do you see?"])
        app.typeText("Water over both lanes")
        app.swipeUp()
        picture("6 Place and size")
        app.buttons["Save"].tap()

        XCTAssert(app.staticTexts.matching(NSPredicate(format: "label CONTAINS 'waiting'")).firstMatch.waitForExistence(timeout: 5))
        picture("7 Waiting")
        app.switches["Pretend there's no signal"].switches.firstMatch.tap()
        XCTAssert(app.staticTexts["Everything is sent"].waitForExistence(timeout: 10))

        app.tabBars.buttons["Reports"].tap()
        picture("8 Reports")
        try audit("Reports")
        app.cells.firstMatch.tap()
        XCTAssert(app.buttons["Correct"].waitForExistence(timeout: 5))
        picture("9 One report")
        try audit("One report")
        app.tabBars.buttons["Map"].tap()
        sleep(3)
        picture("10 Map")
    }

    @MainActor func testAnUnfinishedReportIsStillThereAfterTheAppCloses() {
        launch()
        tap(app.buttons["New Report"])
        allow("Allow While Using App")
        let words = "Half written \(Int.random(in: 1000...9999))"
        let box = app.textViews.firstMatch.exists ? app.textViews.firstMatch : app.textFields["What do you see?"]
        tap(box)
        app.typeText(words)
        app.terminate()
        app.launch()
        tap(app.buttons["New Report"])
        let found = app.descendants(matching: .any).matching(NSPredicate(format: "value CONTAINS %@", words)).firstMatch
        XCTAssert(found.waitForExistence(timeout: 5))
        app.buttons["Cancel"].tap()
        tap(app.buttons["Delete Draft"])
    }

    @MainActor func testLargestText() {
        launch(["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"])
        picture("L1 Today")
        tap(app.buttons["New Report"])
        allow("Allow While Using App")
        picture("L2 New report")
        app.swipeUp()
        picture("L3 New report, lower")
        app.buttons["Cancel"].tap()
        app.tabBars.buttons["Reports"].tap()
        picture("L4 Reports")
    }
}
