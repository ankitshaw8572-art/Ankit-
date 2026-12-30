import React, { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  getSoundPrefs,
  playSound,
  subscribeSoundPrefs,
  updateSoundPrefs,
  type SoundEffectType,
  type SoundPreferences,
} from '../lib/soundEffects.ts';

const TEST_SOUNDS: Array<{ label: string; type: SoundEffectType }> = [
  { label: 'Click', type: 'click' },
  { label: 'Nav', type: 'nav' },
  { label: 'Success', type: 'success' },
  { label: 'Error', type: 'error' },
  { label: 'Notify', type: 'notification' },
  { label: 'Security', type: 'security' },
  { label: 'Camera', type: 'camera' },
  { label: 'Send', type: 'send' },
  { label: 'Alarm', type: 'alarm' },
];

export const SoundControlMenu: React.FC = () => {
  const [prefs, setPrefs] = useState<SoundPreferences>(() => getSoundPrefs());
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return subscribeSoundPrefs(setPrefs);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  const toggleMaster = () => {
    const next = !prefs.enabled;
    updateSoundPrefs({ enabled: next });
    if (next) {
      playSound('toggleOn', true);
    }
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        data-sound="open"
        onClick={() => setOpen((v) => !v)}
        aria-label="Sound settings"
        title={prefs.enabled ? 'Sound On — Click for volume & sound controls' : 'Sound Muted — Click to enable'}
        className={`p-2 rounded-lg border transition-colors ${
          prefs.enabled
            ? 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
            : 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/40 text-red-600 dark:text-red-400'
        }`}
      >
        {prefs.enabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl z-50 p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="font-bold text-slate-900 dark:text-white">Sound Effects</div>
              <div className="text-[11px] text-slate-500">
                {prefs.enabled ? `Active · ${Math.round(prefs.volume * 100)}% volume` : 'Muted'}
              </div>
            </div>
            <button
              type="button"
              data-sound={prefs.enabled ? 'toggleOff' : 'toggleOn'}
              onClick={toggleMaster}
              className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                prefs.enabled
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
              }`}
            >
              {prefs.enabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
              <span>Master Volume</span>
              <span className="font-mono tabular-nums">{Math.round(prefs.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(prefs.volume * 100)}
              onChange={(e) => {
                const vol = Number(e.target.value) / 100;
                updateSoundPrefs({ volume: vol, enabled: vol > 0 ? true : prefs.enabled });
              }}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            {[
              { key: 'uiClicks' as const, label: 'Buttons, Tabs & Toggles' },
              { key: 'notifications' as const, label: 'Alerts, Success, Errors & Camera' },
              { key: 'callsAndAlarms' as const, label: 'Calls, Ringtones & Alarms' },
              { key: 'typingSound' as const, label: 'Keyboard Typing Sound' },
            ].map((row) => (
              <label key={row.key} className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="text-slate-700 dark:text-slate-300">{row.label}</span>
                <input
                  type="checkbox"
                  checked={prefs[row.key]}
                  onChange={(e) => updateSoundPrefs({ [row.key]: e.target.checked })}
                  className="accent-blue-600 w-3.5 h-3.5"
                />
              </label>
            ))}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="text-[11px] font-semibold text-slate-500">Test Sounds</div>
            <div className="grid grid-cols-3 gap-1.5">
              {TEST_SOUNDS.map((item) => (
                <button
                  key={item.type}
                  type="button"
                  data-sound={item.type}
                  onClick={() => playSound(item.type, true)}
                  className="py-1 px-2 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
