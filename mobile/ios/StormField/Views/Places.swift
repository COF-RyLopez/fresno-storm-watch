import MapKit
import SwiftData
import SwiftUI

extension Report.Place {
    var coordinate: CLLocationCoordinate2D { .init(latitude: latitude, longitude: longitude) }
    static let county = MKCoordinateRegion(center: .init(latitude: 36.76, longitude: -119.65), span: .init(latitudeDelta: 1.4, longitudeDelta: 1.9))
}

/// A small, still map with the pin on it.
struct PlaceMap: View {
    let place: Report.Place
    var body: some View {
        Map(position: .constant(.region(.init(center: place.coordinate, latitudinalMeters: 500, longitudinalMeters: 500))), interactionModes: []) {
            Marker("", coordinate: place.coordinate)
        }
    }
}

/// Move the map under the pin. Easier with wet or gloved hands than dragging a pin.
struct PlacePicker: View {
    @Binding var place: Report.Place?
    @Environment(\.dismiss) private var dismiss
    @State private var camera: MapCameraPosition = .automatic
    @State private var center: CLLocationCoordinate2D?

    var body: some View {
        NavigationStack {
            Map(position: $camera) { UserAnnotation() }
                .mapStyle(.hybrid)
                .mapControls { MapUserLocationButton(); MapCompass(); MapScaleView() }
                .onMapCameraChange(frequency: .continuous) { center = $0.region.center }
                .overlay {
                    Image(systemName: "mappin")
                        .font(.system(size: 40))
                        .foregroundStyle(.red)
                        .shadow(radius: 2)
                        .offset(y: -20)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
                .navigationTitle("Move Map to the Spot")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel", role: .cancel) { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") {
                            if let center { place = .init(latitude: center.latitude, longitude: center.longitude, accuracy: nil, movedByHand: true) }
                            dismiss()
                        }
                        .disabled(center == nil)
                    }
                }
        }
        .onAppear {
            camera = .region(place.map { .init(center: $0.coordinate, latitudinalMeters: 400, longitudinalMeters: 400) } ?? Report.Place.county)
        }
    }
}

struct ReportsMap: View {
    @Query(sort: \Entry.recorded) private var entries: [Entry]
    @State private var chosen: UUID?

    /// One report alone would zoom in until nothing around it shows.
    private var opening: MapCameraPosition {
        switch placed.count {
        case 0: .region(Report.Place.county)
        case 1: placed[0].place.map { .region(.init(center: $0.coordinate, latitudinalMeters: 5000, longitudinalMeters: 5000)) } ?? .automatic
        default: .automatic
        }
    }
    private var placed: [Report] { entries.compactMap(\.report).filter { $0.place != nil } }

    var body: some View {
        NavigationStack {
            Map(initialPosition: opening, selection: $chosen) {
                ForEach(placed) { report in
                    if let place = report.place {
                        Marker(report.title, systemImage: report.symbol, coordinate: place.coordinate)
                            .tint(report.passable == .no ? .red : .blue)
                            .tag(report.id)
                    }
                }
            }
            .overlay {
                if placed.isEmpty {
                    Text("Reports with a place show up here.").padding().glassEffect()
                }
            }
            .navigationTitle("Map")
            .navigationBarTitleDisplayMode(.inline)
            .navigationDestination(item: $chosen) { id in
                if let entry = entries.first(where: { $0.id == id }), let report = entry.report { ReportDetail(entry: entry, report: report) }
            }
        }
    }
}
