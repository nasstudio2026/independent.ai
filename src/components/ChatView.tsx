import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Download,
  ExternalLink,
  ImagePlus,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import type { ChatMessage, UploadedImage, UserProfile } from '../types';

interface ChatViewProps {
  activeChatId: string | null;
  messages: ChatMessage[];
  sending: boolean;
  error: string | null;
  onDismissError: () => void;
  onSendMessage: (payload: { text: string; images: UploadedImage[] }) => Promise<void>;
  user: UserProfile;
  onSwitchToLogin: () => void;
}

function renderInlineTokens(segment: string, keyPrefix: string): React.ReactNode {
  const tokenRegex = /(https?:\/\/[^\s<>()]+|[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}|\*\*[^*]+\*\*)/g;
  const parts = segment.split(tokenRegex);

  return parts.map((part, idx) => {
    const key = `${keyPrefix}_${idx}`;
    if (/^\*\*[^*]+\*\*$/.test(part)) {
      return (
        <strong key={key} className="font-semibold text-[#141414]">
          {renderInlineTokens(part.slice(2, -2), `${key}_b`)}
        </strong>
      );
    }
    if (/^https?:\/\//i.test(part)) {
      const cleanUrl = part.replace(/[.,!?;:]+$/, '');
      const trailing = part.slice(cleanUrl.length);
      return (
        <React.Fragment key={key}>
          <a
            href={cleanUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[#EA580C] underline underline-offset-2 hover:text-[#C2410C] break-all"
          >
            {cleanUrl}
          </a>
          {trailing}
        </React.Fragment>
      );
    }
    if (/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(part)) {
      return (
        <a
          key={key}
          href={`mailto:${part}`}
          className="text-[#EA580C] underline underline-offset-2 hover:text-[#C2410C]"
        >
          {part}
        </a>
      );
    }
    return <React.Fragment key={key}>{part}</React.Fragment>;
  });
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');

  return lines.map((line, lineIdx) => {
    const bulletMatch = line.match(/^\s*[*-]\s+(.+)$/);
    if (bulletMatch) {
      return (
        <div key={lineIdx} className="flex items-start gap-2 pl-1">
          <span className="text-[#EA580C] select-none" aria-hidden="true">
            •
          </span>
          <span className="flex-1">{renderInlineTokens(bulletMatch[1], `l_${lineIdx}`)}</span>
        </div>
      );
    }
    return (
      <React.Fragment key={lineIdx}>
        {renderInlineTokens(line, `l_${lineIdx}`)}
        {lineIdx < lines.length - 1 && <br />}
      </React.Fragment>
    );
  });
}

export function ChatView({
  activeChatId,
  messages,
  sending,
  error,
  onDismissError,
  onSendMessage,
  user,
  onSwitchToLogin,
}: ChatViewProps) {
  const draftStorageKey = `nas_draft_${user.id}_${activeChatId || 'new'}`;
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(`nas_draft_${user.id}_${activeChatId || 'new'}`) || '';
    } catch {
      return '';
    }
  });
  const [stagedImages, setStagedImages] = useState<UploadedImage[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadWarning, setUploadWarning] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    try {
      setText(localStorage.getItem(draftStorageKey) || '');
    } catch {
      setText('');
    }
  }, [draftStorageKey]);

  useEffect(() => {
    try {
      if (text) {
        localStorage.setItem(draftStorageKey, text);
      } else {
        localStorage.removeItem(draftStorageKey);
      }
    } catch {
      // Ignore storage errors
    }
  }, [draftStorageKey, text]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  function processFiles(fileList: FileList | File[]) {
    setUploadWarning(null);
    if (user.limits.dailyPhotosSent === 0) {
      setUploadWarning(
        'Photo uploads are disabled in Guest mode. Log in or sign up for a Free account to upload photos.'
      );
      return;
    }

    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      setUploadWarning('Please choose an image file (PNG, JPG, WebP, or GIF).');
      return;
    }

    const remainingSlots = Math.max(0, 4 - stagedImages.length);
    for (const file of files.slice(0, remainingSlots)) {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setStagedImages((prev) => [
            ...prev.slice(0, 3),
            {
              dataUrl: reader.result as string,
              mimeType: file.type || 'image/jpeg',
              name: file.name,
            },
          ]);
        }
      };
      reader.readAsDataURL(file);
    }
  }

  function handleDragEnter(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  }

  function handleDragOver(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
  }

  function handleDragLeave(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragging(false);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFiles(e.dataTransfer.files);
    }
  }

  async function submitCurrent() {
    if (sending) return;
    if (!text.trim() && stagedImages.length === 0) return;

    const currentText = text;
    const currentImages = stagedImages;
    setText('');
    try {
      localStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore storage errors
    }
    setStagedImages([]);
    setUploadWarning(null);
    await onSendMessage({ text: currentText, images: currentImages });
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitCurrent();
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      const imageFiles = Array.from(items).filter((f) => f.type.startsWith('image/'));
      if (imageFiles.length > 0) {
        e.preventDefault();
        processFiles(imageFiles);
      }
    }
  }

  return (
    <div
      className="relative flex-1 flex flex-col min-h-0 bg-white"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag-and-drop photo overlay */}
      {isDragging && (
        <div className="absolute inset-4 z-30 rounded-2xl border-2 border-dashed border-[#EA580C] bg-[#FFF7ED]/95 flex flex-col items-center justify-center gap-3 pointer-events-none">
          <div className="w-12 h-12 rounded-full bg-[#EA580C]/10 flex items-center justify-center">
            <Upload className="w-6 h-6 text-[#EA580C]" />
          </div>
          <div className="text-base font-semibold text-[#141414]">
            Drop photos into chat
          </div>
          <div className="text-xs text-[#6B7280]">
            Independent. will analyze them right away
          </div>
        </div>
      )}

      {/* Messages / Empty Center Prompt */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6">
        {messages.length === 0 ? (
          <div className="h-full min-h-[380px] max-w-2xl mx-auto flex flex-col items-center justify-center text-center py-12 space-y-5">
            <h1 className="text-5xl sm:text-6xl font-bold tracking-tight text-[#141414] [text-wrap:balance]">
              independent.
            </h1>
            <p className="text-sm sm:text-base text-[#6B7280] max-w-lg leading-relaxed">
              Try{' '}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="text-[#141414] underline underline-offset-4 hover:text-[#EA580C] cursor-pointer"
              >
                &lsquo;What&rsquo;s in this photo?&rsquo;
              </button>
              ,{' '}
              <button
                type="button"
                onClick={() => {
                  setText('Summarize this link: https://');
                  textareaRef.current?.focus();
                }}
                className="text-[#141414] underline underline-offset-4 hover:text-[#EA580C] cursor-pointer"
              >
                &lsquo;Summarize a link&rsquo;
              </button>
              , or{' '}
              <button
                type="button"
                onClick={() => {
                  setText('Tell me about Nas Studio and your apps.');
                  textareaRef.current?.focus();
                }}
                className="text-[#141414] underline underline-offset-4 hover:text-[#EA580C] cursor-pointer"
              >
                &lsquo;Tell me about Nas Studio.&rsquo;
              </button>
            </p>

            {user.isGuest && (
              <div className="pt-2 text-xs text-[#6B7280] flex items-center gap-2">
                <span>Guest mode (10 daily texts)</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={onSwitchToLogin}
                  className="text-[#EA580C] font-medium hover:underline cursor-pointer"
                >
                  Log in for photos & voice
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-3xl mx-auto py-8 space-y-6">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] sm:max-w-[78%] space-y-3 ${
                      isUser
                        ? 'bg-[#F3F4F6] text-[#141414] px-4 py-3 rounded-2xl'
                        : 'text-[#141414] py-1'
                    }`}
                  >
                    {msg.images && msg.images.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {msg.images.map((img, i) => (
                          <img
                            key={i}
                            src={img.dataUrl}
                            alt={img.name || 'Uploaded photo'}
                            referrerPolicy="no-referrer"
                            className="max-h-60 rounded-xl border border-black/10 object-cover"
                          />
                        ))}
                      </div>
                    )}

                    {msg.content && (
                      <div className="text-[15px] leading-relaxed break-words">
                        {renderFormattedText(msg.content)}
                      </div>
                    )}

                    {msg.generatedImage && (
                      <div className="space-y-2 pt-1">
                        <img
                          src={msg.generatedImage}
                          alt="Generated artwork"
                          referrerPolicy="no-referrer"
                          className="max-w-sm w-full rounded-xl border border-black/10 object-cover"
                        />
                        <div>
                          <a
                            href={msg.generatedImage}
                            download={`nas-studio-${msg.id}.png`}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B7280] hover:text-[#141414]"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Save image</span>
                          </a>
                        </div>
                      </div>
                    )}

                    {!isUser && msg.links && msg.links.length > 0 && (
                      <div className="pt-2 space-y-1.5 border-t border-black/8">
                        <div className="text-xs font-medium text-[#6B7280]">
                          Links read automatically
                        </div>
                        {msg.links.map((link, idx) => (
                          <a
                            key={idx}
                            href={link.url}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FAFAFA] border border-black/8 hover:border-black/20 text-xs transition-colors"
                          >
                            <span className="truncate font-medium text-[#141414]">
                              {link.title}
                            </span>
                            <ExternalLink className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex items-start">
                <div className="py-2 text-sm text-[#6B7280] flex items-center gap-2">
                  <span className="inline-block w-2 h-2 rounded-full bg-[#EA580C] animate-pulse" />
                  <span>Independent. is thinking...</span>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {/* Bottom Message Input Bar */}
      <div className="px-4 sm:px-6 pb-5 pt-2 bg-white">
        <div className="max-w-3xl mx-auto space-y-2">
          {(error || uploadWarning) && (
            <div className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              <span>{error || uploadWarning}</span>
              <button
                type="button"
                onClick={() => {
                  onDismissError();
                  setUploadWarning(null);
                }}
                className="text-red-700 hover:text-red-900 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="border border-black/14 rounded-2xl bg-white shadow-xs focus-within:border-black/30 transition-colors p-2">
            {stagedImages.length > 0 && (
              <div className="flex flex-wrap gap-2 px-2 pt-1 pb-2">
                {stagedImages.map((img, idx) => (
                  <div key={idx} className="relative group">
                    <img
                      src={img.dataUrl}
                      alt={img.name || 'Staged upload'}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-lg object-cover border border-black/10"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setStagedImages((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Remove image"
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#141414] text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) processFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                title="Upload photos (or drag & drop anywhere)"
                aria-label="Upload photos"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-[#4B5563] hover:text-[#141414] hover:bg-black/5 transition-colors cursor-pointer shrink-0"
              >
                {stagedImages.length > 0 ? (
                  <ImagePlus className="w-5 h-5" />
                ) : (
                  <Plus className="w-5 h-5" />
                )}
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder="Message Independent..."
                className="flex-1 resize-none bg-transparent py-2.5 text-sm text-[#141414] placeholder:text-[#9CA3AF] focus:outline-none max-h-36"
              />

              <button
                type="button"
                onClick={() => void submitCurrent()}
                disabled={sending || (!text.trim() && stagedImages.length === 0)}
                aria-label="Send message"
                className="w-10 h-10 rounded-xl bg-[#EA580C] hover:bg-[#C2410C] disabled:bg-[#EA580C]/40 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-[#6B7280] tabular-nums">
            <span>
              Drag & drop photos or paste any link to read automatically
            </span>
            <span>
              Texts: {user.usage.dailyTexts}/{user.limits.dailyTexts} · Photos:{' '}
              {user.limits.dailyPhotosSent === 0
                ? 'Off'
                : `${user.usage.dailyPhotosSent}/${user.limits.dailyPhotosSent}`}{' '}
              · Generated:{' '}
              {user.limits.dailyPhotosGenerated === 0
                ? 'Off'
                : `${user.usage.dailyPhotosGenerated}/${user.limits.dailyPhotosGenerated}`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
