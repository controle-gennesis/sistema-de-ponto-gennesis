const { withAndroidManifest } = require('expo/config-plugins');

const MUDANCAS = ['screenSize', 'smallestScreenSize', 'screenLayout', 'orientation'];

/**
 * Android: libera a MainActivity para a janelinha flutuante (imagem sobre imagem) da chamada de vídeo.
 * Sem `configChanges` o app seria recriado ao virar janelinha.
 */
module.exports = function withPictureInPicture(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const atividade = app?.activity?.find((a) => a.$?.['android:name'] === '.MainActivity');
    if (!atividade) throw new Error('withPictureInPicture: não achei a MainActivity no manifesto');
    atividade.$['android:supportsPictureInPicture'] = 'true';
    const atuais = (atividade.$['android:configChanges'] ?? '').split('|').filter(Boolean);
    atividade.$['android:configChanges'] = Array.from(new Set([...atuais, ...MUDANCAS])).join('|');
    return cfg;
  });
};
