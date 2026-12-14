const { withMainApplication } = require('expo/config-plugins');

const LINHA = 'com.oney.WebRTCModule.WebRTCModuleOptions.getInstance().enableMediaProjectionService = true';

/**
 * Android: para compartilhar a tela, o sistema exige um serviço em primeiro plano, que a biblioteca de
 * vídeo só liga se for pedido na abertura do app.
 */
module.exports = function withCompartilharTela(config) {
  return withMainApplication(config, (cfg) => {
    const codigo = cfg.modResults.contents;
    if (codigo.includes('enableMediaProjectionService')) return cfg;
    const alvo = /super\.onCreate\(\)[^\n]*\n/;
    if (!alvo.test(codigo)) throw new Error('withCompartilharTela: não achei o onCreate do MainApplication');
    const fim = cfg.modResults.language === 'java' ? ';' : '';
    cfg.modResults.contents = codigo.replace(alvo, (linha) => `${linha}    ${LINHA}${fim}\n`);
    return cfg;
  });
};
