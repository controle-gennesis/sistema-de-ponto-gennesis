Pod::Spec.new do |s|
  s.name           = 'LigacaoCallKit'
  s.version        = '1.0.0'
  s.summary        = 'Indicador de ligação em andamento (CallKit) no iPhone'
  s.description    = 'Reporta a ligação ao CallKit só para o sistema mostrar que ela está ativa.'
  s.author         = 'Gennesis'
  s.homepage       = 'https://gennesis.com.br'
  s.platforms      = { :ios => '15.1' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.frameworks = 'PushKit', 'CallKit'

  s.source_files = '**/*.{h,m,swift}'
end
