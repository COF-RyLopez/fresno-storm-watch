import CoreLocation
import Observation

/// The phone's place and the way it points, read only while a report or check-in is open.
@Observable
final class Whereabouts: NSObject, CLLocationManagerDelegate {
    private(set) var place: Report.Place?
    private(set) var facing: Double?
    private(set) var refused = false
    @ObservationIgnored private let manager = CLLocationManager()

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyBest
    }

    func start() {
        manager.requestWhenInUseAuthorization()
        manager.startUpdatingLocation()
        if CLLocationManager.headingAvailable() { manager.startUpdatingHeading() }
    }
    func stop() {
        manager.stopUpdatingLocation()
        manager.stopUpdatingHeading()
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        // An old reading from before the drive here would put the report in the wrong place.
        guard let last = locations.last, last.horizontalAccuracy >= 0, last.timestamp.timeIntervalSinceNow > -30 else { return }
        let place = Report.Place(latitude: last.coordinate.latitude, longitude: last.coordinate.longitude, accuracy: last.horizontalAccuracy)
        MainActor.assumeIsolated { self.place = place }
    }
    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateHeading heading: CLHeading) {
        let degrees = heading.trueHeading >= 0 && heading.headingAccuracy >= 0 ? heading.trueHeading : nil
        MainActor.assumeIsolated { facing = degrees }
    }
    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let refused = [.denied, .restricted].contains(manager.authorizationStatus)
        MainActor.assumeIsolated { self.refused = refused }
    }
    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: any Error) {}
}
