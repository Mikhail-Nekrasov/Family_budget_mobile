Pod::Spec.new do |s|
  s.name = 'BudgetPrivacy'
  s.version = '1.0.0'
  s.summary = 'Local app lock and app switcher shield'
  s.author = 'Family Budget'
  s.homepage = 'https://github.com/Mikhail-Nekrasov/Family_budget_mobile'
  s.license = 'Proprietary'
  s.platform = :ios, '16.4'
  s.source = { :git => s.homepage, :tag => s.version }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'LocalAuthentication', 'UIKit'
  s.source_files = '*.swift'
  s.swift_version = '5.9'
end
