/**
 * Extensão do iPhone que captura a tela durante a ligação. O sistema roda ela separada do app; os
 * quadros chegam ao app por um soquete na pasta compartilhada (App Group).
 * @type {import('@bacons/apple-targets/app.plugin').Config}
 */
module.exports = {
  type: 'broadcast-upload',
  name: 'TelaConecta',
  displayName: 'Conecta',
  bundleIdentifier: '.tela',
  deploymentTarget: '15.1',
  frameworks: ['ReplayKit', 'CoreImage'],
  entitlements: {
    'com.apple.security.application-groups': ['group.br.com.gennesis.conecta'],
  },
};
