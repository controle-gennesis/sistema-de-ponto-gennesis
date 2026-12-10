'use client';

import React from 'react';
import { splitTextWithMentions } from '@/lib/chatMentions';

export function MentionHighlightedText({
  text,
  className = '',
  mentionClassName = 'font-medium text-red-600 dark:text-red-400',
  onMentionClick,
}: {
  text: string;
  className?: string;
  mentionClassName?: string;
  onMentionClick?: (mention: string) => void;
}) {
  const segments = splitTextWithMentions(text);
  if (!segments.length) return null;

  return (
    <span className={className}>
      {segments.map((seg, i) =>
        seg.type === 'mention' ? (
          <span
            key={i}
            className={onMentionClick ? `${mentionClassName} cursor-pointer hover:underline` : mentionClassName}
            {...(onMentionClick
              ? {
                  role: 'button',
                  tabIndex: 0,
                  title: 'Ver dados do usuário',
                  onClick: (e: React.MouseEvent) => {
                    e.stopPropagation();
                    onMentionClick(seg.value);
                  },
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === 'Enter') onMentionClick(seg.value);
                  },
                }
              : {})}
          >
            {seg.value}
          </span>
        ) : (
          <span key={i}>{seg.value}</span>
        ),
      )}
    </span>
  );
}
