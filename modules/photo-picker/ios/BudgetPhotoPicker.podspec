Pod::Spec.new do |s|
  s.name = 'BudgetPhotoPicker'
  s.version = '1.0.0'
  s.summary = 'Profile photo library handoff for Family Budget'
  s.homepage = 'https://pandabudget.app'
  s.license = { :type => 'Proprietary' }
  s.author = 'Family Budget'
  s.source = { :git => 'https://github.com/Mikhail-Nekrasov/Family_budget_mobile.git' }
  s.platform = :ios, '16.0'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'PhotosUI', 'ImageIO', 'UniformTypeIdentifiers'
  s.source_files = '*.swift'
end
