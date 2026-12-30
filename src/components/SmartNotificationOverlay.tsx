import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, CheckCircle2, Smartphone, X } from 'lucide-react';
import type { NotificationItem, UserPreferences } from '../../shared/types.ts';
import { playSound } from '../lib/soundEffects.ts';

export function playSoftAvailabilityChime() {
  playSound('success');
}

interface WebsiteAvailableBannerProps {
  visible: boolean;
  onClose: () => void;
}

export const WebsiteAvailableBanner: React.FC<WebsiteAvailableBannerProps> = ({
  visible,
  onClose,
}) => {
  useEffect(() => {
    if (visible) {
      playSoftAvailabilityChime();
    }
  }, [visible]);

  if (!visible) return null;

  // Strictly static, clean Light Mode design, no animation, no "Enter to switch"
  return (
    <div
      role="status"
      className="fixed top-4 right-4 z-[80] w-80 rounded-xl border border-slate-200 bg-white text-slate-900 shadow-lg p-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-lg bg-slate-900 text-white flex items-center justify-center text-xs font-bold">
            DI
          </div>
          <div>
            <div className="text-xs font-bold tracking-wide text-slate-900">DHARMA INFOTECH</div>
            <div className="text-[11px] text-slate-500">Now</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close availability notice"
          className="p-1 rounded text-slate-400 hover:text-slate-700"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="mt-2.5 space-y-0.5">
        <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
          <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          Website is available
        </div>
        <p className="text-xs text-slate-600">Your website is now available.</p>
      </div>
    </div>
  );
};

interface SmartNotificationOverlayProps {
  toasts: NotificationItem[];
  prefs: UserPreferences['notifications'];
  onDismiss: (id: string) => void;
  onOpenPage: (targetPage?: string) => void;
}

export const SmartNotificationOverlay: React.FC<SmartNotificationOverlayProps> = ({
  toasts,
  prefs,
  onDismiss,
  onOpenPage,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (!prefs.autoHide || toasts.length === 0) return;
    const latest = toasts[0];
    const timer = setTimeout(() => {
      onDismiss(latest.id);
    }, 6500);
    return () => clearTimeout(timer);
  }, [toasts, prefs.autoHide, onDismiss]);

  if (!prefs.toggles.all || toasts.length === 0) return null;

  const visibleList = prefs.stackNotifications ? toasts.slice(0, 4) : toasts.slice(0, 1);
  const posClass = prefs.position === 'top-left' ? 'top-4 left-4' : 'top-4 right-4';
  const isMobilePreview =
    prefs.platformStyle === 'mobile' ||
    (prefs.platformStyle === 'auto' && typeof window !== 'undefined' && window.innerWidth < 640);

  return (
    <div className={`fixed ${posClass} z-[70] w-80 sm:w-96 space-y-2 pointer-events-none`}>
      <AnimatePresence initial={false}>
        {visibleList.map((item) => {
          const isExpanded = expandedId === item.id;
          const displayMsg =
            prefs.messageLength === 'short' && !isExpanded && item.message.length > 75
              ? `${item.message.slice(0, 72)}...`
              : item.message;

          return (
            <motion.div
              key={item.id}
              initial={
                prefs.transition === 'slide' ? { opacity: 0, y: -18 } : { opacity: 0, scale: 0.98 }
              }
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-auto border bg-white dark:bg-slate-900 shadow-lg p-3.5 text-slate-900 dark:text-slate-100 ${
                isMobilePreview && prefs.mobilePreset === 'iphone'
                  ? 'rounded-2xl border-slate-200 dark:border-slate-700'
                  : 'rounded-xl border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-6 h-6 rounded-md bg-slate-900 dark:bg-blue-600 text-white flex items-center justify-center shrink-0">
                    {isMobilePreview ? (
                      <Smartphone className="w-3.5 h-3.5" />
                    ) : (
                      <Bell className="w-3.5 h-3.5" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold tracking-wide truncate">
                      DHARMA INFOTECH
                      {isMobilePreview && (
                        <span className="ml-1.5 font-normal text-slate-400">
                          · {prefs.mobilePreset === 'iphone' ? 'iPhone' : 'Android'}
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {new Intl.DateTimeFormat('en-IN', {
                        timeZone: 'Asia/Kolkata',
                        dateStyle: 'short',
                        timeStyle: 'short',
                      }).format(new Date(item.createdAt))}{' '}
                      IST
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDismiss(item.id)}
                  aria-label="Dismiss notification"
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div
                onClick={() => onOpenPage(item.targetPage)}
                className="mt-2 cursor-pointer space-y-0.5"
              >
                <div className="text-xs font-bold">{item.title}</div>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  {displayMsg}
                </p>
              </div>

              <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px]">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : item.id)}
                  className="text-slate-500 hover:text-slate-900 dark:hover:text-white font-medium"
                >
                  {isExpanded ? 'Show Less' : 'View Details'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenPage(item.targetPage);
                    onDismiss(item.id);
                  }}
                  className="font-semibold text-blue-600 dark:text-blue-400"
                >
                  Open Page
                </button>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
