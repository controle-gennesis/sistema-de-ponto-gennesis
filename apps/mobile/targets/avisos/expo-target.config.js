/**
 * Extensão que roda no iPhone quando chega um aviso do chat: troca o ícone do app pela foto de quem
 * mandou (ou do grupo), como no WhatsApp. O código está em NotificationService.swift.
 *
 * @type {import('@bacons/apple-targets/app.plugin').ConfigFunction}
 */
module.exports = () => ({
  type: 'notification-service',
  name: 'AvisosConecta',
  bundleIdentifier: '.avisos',
  deploymentTarget: '15.1',
  frameworks: ['UserNotifications', 'Intents'],
});
