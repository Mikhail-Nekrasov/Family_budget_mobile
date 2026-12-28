import ExpoModulesCore
import ImageIO
import PhotosUI
import UniformTypeIdentifiers
import UIKit

public final class BudgetPhotoPickerModule: Module {
  private let coordinator = LibraryCoordinator()

  public func definition() -> ModuleDefinition {
    Name("BudgetPhotoPicker")

    AsyncFunction("open") { (id: String, promise: Promise) in
      self.coordinator.open(id, promise)
    }.runOnQueue(DispatchQueue.main)

    AsyncFunction("close") { (id: String, promise: Promise) in
      self.coordinator.close(id) { promise.resolve(nil) }
    }.runOnQueue(DispatchQueue.main)

    OnDestroy { [coordinator = self.coordinator] in
      DispatchQueue.main.async { coordinator.close(coordinator.id) {} }
    }
  }
}

private final class LibraryCoordinator: NSObject, PHPickerViewControllerDelegate {
  var picker: PHPickerViewController?
  var id = ""
  private var pending: Promise?
  private var loading: Progress?

  // The RN editor is a transparent modal. Expo may still report its parent
  // as current while UIKit is completing presentation.
  private var opening: Promise?

  func open(_ session: String, _ promise: Promise) {
    guard opening == nil, picker == nil else {
      promise.resolve(["fallback": true, "reason": "busy"] as [String: Any])
      return
    }
    id = session
    opening = promise
    presentWhenReady(session, attempts: 30)
  }

  private func presentWhenReady(_ session: String, attempts: Int) {
    guard id == session, let promise = opening else { return }
    let top = editorController(session)
    guard let host = top, host.viewIfLoaded?.window != nil,
          !host.isBeingPresented, !host.isBeingDismissed,
          host.transitionCoordinator == nil, host.presentedViewController == nil else {
      if attempts > 0 {
        DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(16)) { [weak self] in
          self?.presentWhenReady(session, attempts: attempts - 1)
        }
      } else {
        opening = nil
        let reason = top?.viewIfLoaded?.window == nil ? "no-window" : "transition-busy"
        promise.resolve(["fallback": true, "reason": reason] as [String: Any])
      }
      return
    }
    opening = nil
    start(session, host, promise)
  }

  // Find only the React modal for this request, even with multiple UIKit windows.
  private func editorController(_ session: String) -> UIViewController? {
    let marker = "budget-photo-host-" + session
    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes
      where scene.activationState == .foregroundActive {
      var views = scene.windows.filter { !$0.isHidden }.map { $0 as UIView }
      while let view = views.popLast() {
        if view.accessibilityIdentifier == marker {
          var responder: UIResponder? = view.next
          while let current = responder {
            if let controller = current as? UIViewController { return controller }
            responder = current.next
          }
        }
        views.append(contentsOf: view.subviews)
      }
    }
    return nil
  }

  func start(_ session: String, _ presenter: UIViewController, _ promise: Promise) {
    var config = PHPickerConfiguration()
    config.filter = .images
    config.selectionLimit = 1
    config.preferredAssetRepresentationMode = .current
    let controller = PHPickerViewController(configuration: config)
    controller.modalPresentationStyle = .pageSheet
    controller.isModalInPresentation = true
    controller.delegate = self
    id = session
    pending = promise
    picker = controller
    // UIKit may establish the presentation asynchronously. Completion is
    // authoritative. The watchdog only handles a picker that never attached.
    let watchdog = DispatchWorkItem { [weak self, weak controller] in
      guard let self, let controller, self.picker === controller,
            self.pending != nil, controller.viewIfLoaded?.window == nil,
            controller.presentingViewController == nil, !controller.isBeingPresented else { return }
      controller.delegate = nil
      self.pending = nil
      self.picker = nil
      promise.resolve(["fallback": true, "reason": "picker-not-attached"] as [String: Any])
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: watchdog)
    presenter.present(controller, animated: true) { watchdog.cancel() }
  }

  func close(_ session: String, completion: @escaping () -> Void) {
    guard session == id else { completion(); return }
    let queued = opening
    opening = nil
    queued?.resolve(nil)
    guard let controller = picker else { completion(); return }
    picker = nil
    controller.delegate = nil
    loading?.cancel()
    loading = nil
    let waiting = pending
    pending = nil
    controller.dismiss(animated: true) {
      waiting?.resolve(nil)
      completion()
    }
  }

  func picker(_ controller: PHPickerViewController, didFinishPicking results: [PHPickerResult]) {
    guard controller === picker, pending != nil else { return }
    guard let provider = results.first?.itemProvider else { close(id) {}; return }
    guard loading == nil else { return }
    let session = id
    // Keep Photos on screen while the editor prepares its first frame.
    loading = provider.loadFileRepresentation(forTypeIdentifier: UTType.image.identifier) { [weak self] url, _ in
      // The provider URL is only valid inside this callback.
      let image = url.flatMap { try? makeDraft($0) }
      DispatchQueue.main.async {
        guard let self, self.id == session, let promise = self.pending else {
          if let image { try? FileManager.default.removeItem(at: image.file) }
          return
        }
        self.pending = nil
        self.loading = nil
        guard let image else {
          self.close(session) { promise.reject("E_PHOTO", "Unable to load image") }
          return
        }
        let result: [String: Any] = [
          "uri": image.file.absoluteString, "width": image.width, "height": image.height
        ]
        promise.resolve(result)
      }
    }
  }
}

// Normalize EXIF orientation and bound memory for the 320 px crop at up to 5x zoom.
private func makeDraft(_ url: URL) throws -> (file: URL, width: Int, height: Int) {
  let options: [CFString: Any] = [
    kCGImageSourceCreateThumbnailFromImageAlways: true,
    kCGImageSourceCreateThumbnailWithTransform: true,
    kCGImageSourceThumbnailMaxPixelSize: 2560
  ]
  guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
        let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
        let data = UIImage(cgImage: image).jpegData(compressionQuality: 0.96) else {
    throw CocoaError(.fileReadCorruptFile)
  }
  let file = try FileManager.default.url(for: .cachesDirectory, in: .userDomainMask, appropriateFor: nil, create: true).appendingPathComponent(UUID().uuidString + ".jpg")
  try data.write(to: file, options: .atomic)
  return (file, image.width, image.height)
}
