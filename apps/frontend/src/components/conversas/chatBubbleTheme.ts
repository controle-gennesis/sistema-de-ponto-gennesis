/**
 * Bolhas da página Conversas: as próprias em rosa claro (vinho no tema escuro).
 * As variáveis --chat-* vêm do tema escolhido e já vêm com contraste calculado.
 */
export const incomingChatBubbleClass =
  'bg-white text-gray-900 dark:bg-gray-800 dark:text-gray-100';

export const ownChatBubbleClass =
  'bg-[var(--chat-bolha,#fde4e4)] dark:bg-[var(--chat-bolha-escura,#4a2529)] text-[color:var(--chat-texto,#111827)] dark:text-[color:var(--chat-texto-escuro,#f3f4f6)]';

export const ownChatBubbleDeletedClass =
  'bg-[var(--chat-bolha,#fde4e4)] opacity-70 dark:bg-[var(--chat-bolha-escura,#4a2529)] text-[color:var(--chat-suave,#6b7280)] dark:text-[color:var(--chat-suave-escuro,#d1d5db)]';

export const ownChatMetaTextClass =
  'text-[color:var(--chat-suave,#6b7280)] dark:text-[color:var(--chat-suave-escuro,#d1d5db)]';

export const ownChatReadCheckClass =
  'text-[color:var(--chat-lida,#0ea5e9)] dark:text-[color:var(--chat-lida-escuro,#7dd3fc)]';

export const ownChatUnreadCheckClass =
  'text-[color:var(--chat-suave,#6b7280)] dark:text-[color:var(--chat-suave-escuro,#d1d5db)]';

export const ownChatMentionClass =
  'font-semibold underline text-[color:var(--chat-destaque,#b91c1c)] dark:text-[color:var(--chat-destaque-escuro,#fca5a5)]';

export const ownChatReplyBoxClass =
  'bg-black/[0.05] dark:bg-black/20';

export const ownChatReplyAccentClass =
  'bg-[var(--chat-destaque,#ef4444)] dark:bg-[var(--chat-destaque-escuro,#f87171)]';

export const ownChatReplyTitleClass =
  'text-[color:var(--chat-destaque,#dc2626)] dark:text-[color:var(--chat-destaque-escuro,#fca5a5)]';

export const ownChatAttachmentCardClass =
  'border-black/10 bg-black/[0.05] dark:border-white/15 dark:bg-black/20';

export const ownChatAttachmentIconClass =
  'bg-white/80 text-[color:var(--chat-icone,#dc2626)] dark:bg-white/10 dark:text-[color:var(--chat-destaque-escuro,#fca5a5)]';

export const ownChatBubbleMenuBtnClass =
  'hover:opacity-70 text-[color:var(--chat-suave,#6b7280)] dark:text-[color:var(--chat-suave-escuro,#d1d5db)]';

export const ownChatPinClass =
  'text-[color:var(--chat-suave,#6b7280)] dark:text-[color:var(--chat-suave-escuro,#d1d5db)]';

/** Botões "Ver" e "Salvar" do arquivo. */
export const ownChatActionClass =
  'hover:bg-black/[0.05] dark:hover:bg-black/20 text-[color:var(--chat-destaque,#dc2626)] dark:text-[color:var(--chat-destaque-escuro,#fca5a5)]';

export const ownChatStarClass =
  'text-amber-500 fill-amber-500 dark:text-amber-300 dark:fill-amber-300';

export const ownChatAudioPlayBtnClass =
  'border-white bg-white text-red-600 hover:bg-white/90';

export const ownChatAudioFocusClass =
  'focus-visible:ring-white/60 focus-visible:ring-offset-red-600';

export const ownChatAudioTrackBgClass = 'bg-white/40';

export const ownChatAudioTrackFillClass = 'bg-white';

export const ownChatAudioThumbClass =
  'border-white bg-white';

export const ownChatAudioTimeClass = 'text-white/80';

export const ownChatAttachmentLinkClass =
  'bg-white/15 text-white hover:bg-white/25';

/** O widget flutuante continua com o estilo anterior. */
export const widgetIncomingChatBubbleClass =
  'bg-white text-gray-900 border border-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border-gray-800';
export const widgetOwnChatBubbleClass =
  'bg-gray-200 text-gray-900 border border-gray-300/70 dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700/70';
export const widgetOwnChatAttachmentLinkClass =
  'bg-gray-300/60 text-gray-800 hover:bg-gray-300/80 dark:bg-gray-900/50 dark:text-gray-200 dark:hover:bg-gray-900/70';
