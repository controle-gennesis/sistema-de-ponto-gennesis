import { Router } from 'express';
import multer from 'multer';
import { WhatsAppController } from '../controllers/WhatsAppController';
import { authenticate } from '../middleware/auth';
import { requireRole } from '../middleware/roleAuth';
import { requireCentralAtendimentos } from '../middleware/permissionAuth';

const router = Router();
const uploadAudio = multer({ storage: multer.memoryStorage(), limits: { fileSize: 16 * 1024 * 1024 } });
const uploadAnexo = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });
const controller = new WhatsAppController();

// Webhook PÚBLICO - Meta WhatsApp Cloud API (verificação GET + eventos POST)
router.get('/webhook', (req, res) => controller.verifyWebhook(req, res));
router.post('/webhook', (req, res, next) => controller.handleWebhook(req, res, next));

router.use(authenticate);
router.use(requireRole(['EMPLOYEE'])); // Apenas quem tem role EMPLOYEE (inclui admin, DP etc.) vê as conversas

router.get('/conversations', requireCentralAtendimentos, (req, res, next) =>
  controller.listConversations(req as any, res, next)
);

router.get('/central-stats', requireCentralAtendimentos, (req, res, next) =>
  controller.centralStats(req as any, res, next)
);
router.get('/central-pending-count', requireCentralAtendimentos, (req, res, next) =>
  controller.centralPendingCount(req as any, res, next)
);

router.get('/medical-certificate-submissions', (req, res, next) =>
  controller.listMedicalCertificateSubmissions(req as any, res, next)
);

router.get('/conversations/:id', requireCentralAtendimentos, (req, res, next) =>
  controller.getConversation(req as any, res, next)
);

router.delete('/conversations/:id', requireCentralAtendimentos, (req, res, next) =>
  controller.deleteConversation(req as any, res, next)
);

router.post('/conversations/:id/messages', requireCentralAtendimentos, (req, res, next) =>
  controller.sendMessageToConversation(req as any, res, next)
);

// Atender (assumir) e devolver à fila
router.post(
  '/conversations/:id/audio',
  requireCentralAtendimentos,
  uploadAudio.single('audio'),
  (req, res, next) => controller.sendAudioToConversation(req as any, res, next)
);
router.post(
  '/conversations/:id/attachment',
  requireCentralAtendimentos,
  uploadAnexo.single('file'),
  (req, res, next) => controller.sendAttachmentToConversation(req as any, res, next)
);
router.get('/atendentes', requireCentralAtendimentos, (req, res, next) =>
  controller.listAtendentes(req as any, res, next)
);
router.post('/conversations/:id/claim', requireCentralAtendimentos, (req, res, next) =>
  controller.claimConversation(req as any, res, next)
);
router.post('/conversations/:id/release', requireCentralAtendimentos, (req, res, next) =>
  controller.releaseConversation(req as any, res, next)
);

// Encerra a conversa para o WhatsApp (status CANCELLED)
router.post('/conversations/:id/end', requireCentralAtendimentos, (req, res, next) =>
  controller.endConversation(req as any, res, next)
);

// Finaliza análise de um submission de atestado (PENDING -> PROCESSED)
router.post('/conversations/:id/submissions/:submissionId/finalize', requireCentralAtendimentos, (req, res, next) =>
  controller.finalizeMedicalCertificateSubmission(req as any, res, next)
);

// Download do arquivo do atestado (Content-Disposition: attachment)
router.get('/conversations/:id/submissions/:submissionId/file', requireCentralAtendimentos, (req, res, next) =>
  controller.downloadMedicalCertificateSubmissionFile(req as any, res, next)
);

export default router;
