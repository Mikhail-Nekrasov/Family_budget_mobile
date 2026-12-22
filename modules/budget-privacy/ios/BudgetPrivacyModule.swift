import ExpoModulesCore
import LocalAuthentication
import UIKit

private final class BudgetShield: NSObject {
  static let shared = BudgetShield()
  private let storage = UserDefaults.standard
  private let key = "budget.privacy.seconds"
  private var cover: UIWindow?
  private var leftAt: TimeInterval?
  private var authenticating = false
  private var prompted = false
  private var locked = true
  private var title: String { storage.string(forKey: key + ".title") ?? "Unlock" }
  var seconds: Int { storage.object(forKey: key) as? Int ?? -1 }

  override init() {
    super.init()
    let center = NotificationCenter.default
    center.addObserver(self, selector: #selector(hide), name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(self, selector: #selector(background), name: UIApplication.didEnterBackgroundNotification, object: nil)
    center.addObserver(self, selector: #selector(activate), name: UIApplication.didBecomeActiveNotification, object: nil)
  }

  @objc private func hide() {
    guard seconds >= 0, cover == nil,
          let scene = UIApplication.shared.connectedScenes.compactMap({$0 as? UIWindowScene})
            .first(where: {$0.activationState != .background}) else { return }
    let window = UIWindow(windowScene: scene)
    let vc = UIViewController()
    vc.view.backgroundColor = .systemBackground
    let button = UIButton(type: .system)
    button.configuration = .filled()
    button.setTitle(title, for: .normal)
    button.addTarget(self, action: #selector(unlock), for: .touchUpInside)
    button.translatesAutoresizingMaskIntoConstraints = false
    vc.view.addSubview(button)
    NSLayoutConstraint.activate([button.centerXAnchor.constraint(equalTo: vc.view.centerXAnchor),
                                 button.centerYAnchor.constraint(equalTo: vc.view.centerYAnchor)])
    window.rootViewController = vc
    window.windowLevel = .alert + 1
    window.isHidden = false
    cover = window
  }

  @objc private func background() {
    prompted = false
    leftAt = ProcessInfo.processInfo.systemUptime
    hide()
  }

  @objc func activate() {
    guard seconds >= 0 else { return }
    if let start = leftAt {
      locked = locked || ProcessInfo.processInfo.systemUptime - start >= Double(seconds)
      leftAt = nil
    }
    if locked {
      hide()
      if !prompted && UIApplication.shared.applicationState == .active { prompted = true; unlock() }
    } else { dismiss() }
  }

  private func dismiss() {
    cover?.isHidden = true
    cover = nil
  }

  private func verify(_ reason: String, completion: @escaping (Bool) -> Void) {
    guard !authenticating else { completion(false); return }
    authenticating = true
    let context = LAContext()
    context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { success, _ in
      DispatchQueue.main.async {
        self.authenticating = false
        completion(success)
      }
    }
  }

  @objc private func unlock() {
    guard !authenticating else { return }
    verify(title) { ok in
      if ok && self.leftAt == nil {
        self.locked = false
        if UIApplication.shared.applicationState == .active { self.dismiss() }
      }
    }
  }

  func configure(_ value: Int, reason: String, completion: @escaping (Bool) -> Void) {
    verify(reason) { ok in
      if ok {
        self.storage.set(value, forKey: self.key)
        self.storage.set(reason, forKey: self.key + ".title")
        self.locked = false
        self.dismiss()
      }
      completion(ok)
    }
  }
}

public class BudgetPrivacyModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BudgetPrivacy")
    AsyncFunction("start") { () -> Int in
      BudgetShield.shared.activate()
      return BudgetShield.shared.seconds
    }.runOnQueue(.main)
    AsyncFunction("configure") { (seconds: Int, reason: String, promise: Promise) in
      BudgetShield.shared.configure(seconds, reason: reason) { promise.resolve($0) }
    }.runOnQueue(.main)
    Function("timeout") { BudgetShield.shared.seconds }
  }
}
