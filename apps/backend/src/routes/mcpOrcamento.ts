/**
 * Conector do Claude (servidor MCP remoto) para enviar orçamentos à caixa de entrada.
 * Montado ANTES do CORS e dos parsers globais: tem os seus próprios limites e cabeçalhos,
 * e os links de envio não passam pelo log de acesso.
 */
import { Router, Request, Response, NextFunction, json, urlencoded } from 'express';
import crypto from 'crypto';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { prisma } from '../lib/prisma';
import { comparePassword } from '../lib/passwordHash';
import { findUserByLoginIdentifier, normalizeLoginIdentifier } from '../lib/loginIdentifier';
import { salvarNaCaixa, validarPlanilha } from '../lib/caixaOrcamento';
import {
  ACESSO_SEGUNDOS,
  CODIGO_SEGUNDOS,
  ENVIO_SEGUNDOS,
  RENOVACAO_SEGUNDOS,
  assinarAcesso,
  assinarCliente,
  consumirUsoUnico,
  criarUsoUnico,
  retornoPermitido,
  retornosDoCliente,
  urlDoConector,
  urlPublica,
  usuarioAutorizado,
  usuarioDoAcesso,
  verUsoUnico,
} from '../lib/mcpOauth';

const router = Router();

const limite = (max: number, soFalhas = false) =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skipSuccessfulRequests: soFalhas,
    message: { error: 'temporarily_unavailable', error_description: 'Muitas tentativas. Aguarde 15 minutos.' },
  });

const corpoJson = json({ limit: '64kb' });
const corpoForm = urlencoded({ extended: false, limit: '64kb' });

const seguro =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, _next: NextFunction) => {
    fn(req, res).catch((error) => {
      console.error('[MCP orçamento]', error instanceof Error ? error.message : error);
      if (!res.headersSent) res.status(500).json({ error: 'server_error' });
    });
  };

const texto = (v: unknown) => (typeof v === 'string' ? v : '');

/* ---------- Descoberta (OAuth) ---------- */

router.get(
  ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp/orcamento'],
  (_req, res) => {
    res.json({
      resource: urlDoConector(),
      authorization_servers: [urlPublica()],
      scopes_supported: ['orcamento', 'offline_access'],
      bearer_methods_supported: ['header'],
    });
  },
);

router.get('/.well-known/oauth-authorization-server', (_req, res) => {
  const base = urlPublica();
  res.json({
    issuer: base,
    authorization_endpoint: `${base}/mcp-oauth/authorize`,
    token_endpoint: `${base}/mcp-oauth/token`,
    registration_endpoint: `${base}/mcp-oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['orcamento', 'offline_access'],
  });
});

router.post('/mcp-oauth/register', limite(100), corpoJson, (req, res) => {
  const uris: unknown = req.body?.redirect_uris;
  if (!Array.isArray(uris) || !uris.length || uris.length > 5 || !uris.every((u) => retornoPermitido(texto(u)))) {
    res.status(400).json({ error: 'invalid_redirect_uri' });
    return;
  }
  res.status(201).json({
    client_id: assinarCliente(uris as string[]),
    redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  });
});

/* ---------- Login ---------- */

const escapar = (v: string) =>
  v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Confere o pedido de autorização; o retorno precisa ser um dos registrados pelo cliente. */
function pedidoValido(p: Record<string, unknown>) {
  const clientId = texto(p.client_id);
  const redirectUri = texto(p.redirect_uri);
  const challenge = texto(p.code_challenge);
  const retornos = retornosDoCliente(clientId);
  if (!retornos || !retornoPermitido(redirectUri)) return null;
  const semPorta = (u: string) => u.replace(/^(http:\/\/(?:localhost|127\.0\.0\.1)):\d+/, '$1');
  if (!retornos.some((r) => semPorta(r) === semPorta(redirectUri))) return null;
  if (p.response_type !== 'code' || p.code_challenge_method !== 'S256' || challenge.length < 43) return null;
  if (p.resource && texto(p.resource).replace(/\/+$/, '') !== urlDoConector()) return null;
  return { clientId, redirectUri, challenge, state: texto(p.state) };
}

function paginaLogin(res: Response, status: number, p: Record<string, unknown>, erro = '') {
  const campos = ['client_id', 'redirect_uri', 'response_type', 'code_challenge', 'code_challenge_method', 'state', 'resource']
    .map((n) => `<input type="hidden" name="${n}" value="${escapar(texto(p[n]))}">`)
    .join('');
  const destino = new URL(texto(p.redirect_uri)).host;
  res
    .status(status)
    .set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; " +
        "form-action 'self' https://claude.ai https://claude.com http://localhost:* http://127.0.0.1:*",
    })
    .type('html')
    .send(`<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Gennesis Conecta — autorizar o Claude</title>
<style>body{font-family:system-ui,sans-serif;background:#f4f4f5;margin:0;display:flex;justify-content:center;padding:48px 16px}
form{background:#fff;border-radius:12px;padding:28px;max-width:340px;width:100%;box-shadow:0 2px 12px #0001}
h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#52525b}label{display:block;font-size:13px;margin:12px 0 4px}
input[type=text],input[type=password]{width:100%;box-sizing:border-box;padding:10px;border:1px solid #d4d4d8;border-radius:8px}
button{margin-top:18px;width:100%;padding:11px;border:0;border-radius:8px;background:#b91c1c;color:#fff;font-weight:600}
.erro{color:#b91c1c}</style></head><body><form method="post" action="/mcp-oauth/authorize">
<h1>Autorizar o Claude</h1><p>Entre com sua conta do Gennesis Conecta para permitir que o Claude envie orçamentos
para a caixa de entrada em seu nome. Depois você volta para <strong>${escapar(destino)}</strong>.</p>
${erro ? `<p class="erro">${escapar(erro)}</p>` : ''}${campos}
<label for="i">E-mail ou CPF</label><input id="i" type="text" name="identifier" autocomplete="username" required>
<label for="s">Senha</label><input id="s" type="password" name="password" autocomplete="current-password" required>
<button type="submit">Entrar e autorizar</button></form></body></html>`);
}

router.get('/mcp-oauth/authorize', limite(300), (req, res) => {
  const p = req.query as Record<string, unknown>;
  if (!pedidoValido(p)) {
    res.status(400).type('text/plain').send('Pedido de autorização inválido. Refaça a conexão pelo Claude.');
    return;
  }
  paginaLogin(res, 200, p);
});

router.post(
  '/mcp-oauth/authorize',
  limite(20, true),
  corpoForm,
  seguro(async (req, res) => {
    const p = (req.body || {}) as Record<string, unknown>;
    const pedido = pedidoValido(p);
    if (!pedido) {
      res.status(400).type('text/plain').send('Pedido de autorização inválido. Refaça a conexão pelo Claude.');
      return;
    }
    const found = await findUserByLoginIdentifier(normalizeLoginIdentifier(p.identifier as string));
    if (!found?.password || !(await comparePassword(texto(p.password), found.password))) {
      paginaLogin(res, 401, p, 'E-mail/CPF ou senha incorretos.');
      return;
    }
    const user = await usuarioAutorizado(found.id);
    if (!user) {
      paginaLogin(res, 403, p, 'Sua conta não tem acesso à página de Orçamentos.');
      return;
    }
    const code = await criarUsoUnico(
      'codigo',
      user.id,
      { c: pedido.clientId, r: pedido.redirectUri, p: pedido.challenge, tv: user.tokenVersion },
      CODIGO_SEGUNDOS,
    );
    const destino = new URL(pedido.redirectUri);
    destino.searchParams.set('code', code);
    if (pedido.state) destino.searchParams.set('state', pedido.state);
    res.redirect(302, destino.toString());
  }),
);

router.post(
  '/mcp-oauth/token',
  limite(100, true),
  corpoForm,
  seguro(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const b = (req.body || {}) as Record<string, unknown>;
    const invalido = () => res.status(400).json({ error: 'invalid_grant' });

    let uso: Awaited<ReturnType<typeof consumirUsoUnico>>;
    if (b.grant_type === 'authorization_code') {
      uso = await consumirUsoUnico('codigo', texto(b.code));
      const desafio = crypto.createHash('sha256').update(texto(b.code_verifier)).digest('base64url');
      if (!uso || uso.dados.c !== b.client_id || uso.dados.r !== b.redirect_uri || uso.dados.p !== desafio) {
        return invalido();
      }
    } else if (b.grant_type === 'refresh_token') {
      uso = await consumirUsoUnico('renovacao', texto(b.refresh_token));
      if (!uso || uso.dados.c !== b.client_id) return invalido();
    } else {
      return res.status(400).json({ error: 'unsupported_grant_type' });
    }

    // Desativado, sem permissão ou com a sessão encerrada: perde o acesso.
    const user = await usuarioAutorizado(uso.userId);
    if (!user || user.tokenVersion !== uso.dados.tv) return invalido();

    const refresh = await criarUsoUnico(
      'renovacao',
      user.id,
      { c: uso.dados.c, tv: user.tokenVersion },
      RENOVACAO_SEGUNDOS,
    );
    return res.json({
      access_token: assinarAcesso(user.id, user.tokenVersion),
      token_type: 'Bearer',
      expires_in: ACESSO_SEGUNDOS,
      refresh_token: refresh,
      scope: 'orcamento offline_access',
    });
  }),
);

/* ---------- MCP (streamable HTTP, sem sessão) ---------- */

const VERSOES = ['2025-11-25', '2025-06-18', '2025-03-26'];

const FERRAMENTA = {
  name: 'preparar_envio',
  title: 'Preparar envio de orçamento',
  description:
    'Gera um link de upload de uso único para mandar a planilha de um orçamento à caixa de entrada do Gennesis Conecta. ' +
    'Depois de chamar, envie o arquivo (.xlsx, .xls ou .csv, até 15 MB) com POST multipart no campo "file".',
  inputSchema: {
    type: 'object',
    properties: {
      nome: { type: 'string', minLength: 1, maxLength: 200, description: 'Nome do orçamento' },
      origem: { type: 'string', minLength: 1, maxLength: 80, description: 'De onde veio o orçamento' },
    },
    required: ['nome', 'origem'],
    additionalProperties: false,
  },
};

async function responder(userId: string, msg: any): Promise<object | null> {
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid request' } };
  }
  if (msg.id === undefined) return null; // notificação
  const ok = (result: object) => ({ jsonrpc: '2.0', id: msg.id, result });
  const falha = (code: number, message: string) => ({ jsonrpc: '2.0', id: msg.id, error: { code, message } });

  switch (msg.method) {
    case 'initialize': {
      const pedida = texto(msg.params?.protocolVersion);
      return ok({
        protocolVersion: VERSOES.includes(pedida) ? pedida : VERSOES[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'gennesis-orcamentos', version: '1.0.0' },
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: [FERRAMENTA] });
    case 'tools/call': {
      if (msg.params?.name !== FERRAMENTA.name) return falha(-32602, 'Ferramenta desconhecida');
      const nome = texto(msg.params?.arguments?.nome).trim().slice(0, 200);
      const origem = texto(msg.params?.arguments?.origem).trim().slice(0, 80);
      if (!nome || !origem) {
        return ok({ isError: true, content: [{ type: 'text', text: 'Informe o nome e a origem do orçamento.' }] });
      }
      const ticket = await criarUsoUnico('envio', userId, { nome, origem }, ENVIO_SEGUNDOS);
      const url = `${urlPublica()}/api/orcamento-caixa/envio/${ticket}`;
      return ok({
        content: [
          {
            type: 'text',
            text:
              `Link de envio (uso único, vale ${ENVIO_SEGUNDOS / 60} minutos):\n${url}\n\n` +
              `Envie a planilha assim:\ncurl -sS -F "file=@CAMINHO_DO_ARQUIVO.xlsx" "${url}"\n\n` +
              'Sucesso responde 201 com o id do orçamento.',
          },
        ],
        structuredContent: { url, expiraEmSegundos: ENVIO_SEGUNDOS },
      });
    }
    default:
      return falha(-32601, 'Método não suportado');
  }
}

router.post(
  '/mcp/orcamento',
  limite(1000),
  seguro(async (req, res) => {
    const token = (req.header('authorization') || '').replace(/^Bearer\s+/i, '');
    const user = token ? await usuarioDoAcesso(token) : null;
    if (!user) {
      res
        .status(401)
        .set(
          'WWW-Authenticate',
          `Bearer resource_metadata="${urlPublica()}/.well-known/oauth-protected-resource/mcp/orcamento"`,
        )
        .json({ error: 'invalid_token' });
      return;
    }
    corpoJson(req, res, (err?: unknown) => {
      if (err) {
        res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
        return;
      }
      responder(user.id, req.body)
        .then((resposta) => (resposta ? res.json(resposta) : res.status(202).end()))
        .catch((error) => {
          console.error('[MCP orçamento]', error instanceof Error ? error.message : error);
          res.status(500).json({ error: 'server_error' });
        });
    });
  }),
);

router.all('/mcp/orcamento', (_req, res) => {
  res.status(405).set('Allow', 'POST').end();
});

/* ---------- Upload pelo link de uso único ---------- */

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

const linkInvalido = { success: false, message: 'Link inválido, já usado ou vencido' };

router.post(
  '/api/orcamento-caixa/envio/:ticket',
  limite(60),
  seguro(async (req, res) => {
    // Confere o link antes de receber o arquivo; só é gasto quando a planilha é válida.
    if (!(await verUsoUnico('envio', req.params.ticket))) {
      res.status(404).json(linkInvalido);
      return;
    }
    upload.single('file')(req, res, (err: unknown) => {
      (async () => {
        if (err) {
          res.status(400).json({ success: false, message: err instanceof Error ? err.message : 'Erro no envio' });
          return;
        }
        let planilha: ReturnType<typeof validarPlanilha>;
        try {
          planilha = validarPlanilha(req.file);
        } catch (e) {
          res.status(400).json({ success: false, message: e instanceof Error ? e.message : 'Arquivo inválido' });
          return;
        }
        const uso = await consumirUsoUnico('envio', req.params.ticket);
        if (!uso || !(await usuarioAutorizado(uso.userId))) {
          res.status(404).json(linkInvalido);
          return;
        }
        const data = await salvarNaCaixa(planilha, uso.dados.nome, uso.dados.origem);
        console.log(`[MCP orçamento] "${data.nome}" recebido (usuário ${uso.userId})`);
        res.status(201).json({ success: true, data });
      })().catch((error) => {
        console.error('[MCP orçamento]', error instanceof Error ? error.message : error);
        if (!res.headersSent) res.status(500).json({ success: false, message: 'Erro ao salvar' });
      });
    });
  }),
);

export default router;
