import React, { useEffect, useState } from 'react';
import { LocateFixed, X } from 'lucide-react';
import type { MeetingInput } from '../lib/meetings';
import type { CheckinMode, Meeting, MeetingStatus } from '../types';
import { MODE_DESCRIPTIONS, MODE_LABELS } from '../types';

interface MeetingModalProps {
  open: boolean;
  editingMeeting: Meeting | null;
  onClose: () => void;
  onSave: (input: MeetingInput, editingId: string | null) => Promise<void>;
}

const INTERVAL_PRESETS = [
  { label: 'Off', value: 0 },
  { label: '5m', value: 300 },
  { label: '10m', value: 600 },
  { label: '15m', value: 900 },
  { label: '30m', value: 1800 },
];

function toDatetimeLocalValue(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const MeetingModal: React.FC<MeetingModalProps> = ({
  open,
  editingMeeting,
  onClose,
  onSave,
}) => {
  const [title, setTitle] = useState('');
  const [room, setRoom] = useState('');
  const [checkinMode, setCheckinMode] = useState<CheckinMode>('basic_link');
  const [rotationEnabled, setRotationEnabled] = useState(false);
  const [rotationIntervalSec, setRotationIntervalSec] = useState(600);
  const [customInterval, setCustomInterval] = useState('');
  const [rotationGraceSec, setRotationGraceSec] = useState(60);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [radiusM, setRadiusM] = useState(150);
  const [accuracyThresholdM, setAccuracyThresholdM] = useState(100);
  const [opensAt, setOpensAt] = useState('');
  const [lateAfterMin, setLateAfterMin] = useState(15);
  const [closesAt, setClosesAt] = useState('');
  const [requireCheckout, setRequireCheckout] = useState(false);
  const [status, setStatus] = useState<MeetingStatus>('active');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    if (editingMeeting) {
      setTitle(editingMeeting.title);
      setRoom(editingMeeting.room);
      setCheckinMode(editingMeeting.checkin_mode);
      setRotationEnabled(editingMeeting.rotation_enabled);
      setRotationIntervalSec(editingMeeting.rotation_interval_sec || 600);
      setCustomInterval(
        editingMeeting.rotation_interval_sec &&
          !INTERVAL_PRESETS.some((p) => p.value === editingMeeting.rotation_interval_sec)
          ? String(editingMeeting.rotation_interval_sec)
          : '',
      );
      setRotationGraceSec(editingMeeting.rotation_grace_sec ?? 60);
      setLat(editingMeeting.venue.lat != null ? String(editingMeeting.venue.lat) : '');
      setLng(editingMeeting.venue.lng != null ? String(editingMeeting.venue.lng) : '');
      setRadiusM(editingMeeting.venue.radius_m ?? 150);
      setAccuracyThresholdM(editingMeeting.venue.accuracy_threshold_m ?? 100);
      setOpensAt(toDatetimeLocalValue(editingMeeting.window.opens_at));
      setLateAfterMin(editingMeeting.window.late_after_min ?? 15);
      setClosesAt(toDatetimeLocalValue(editingMeeting.window.closes_at));
      setRequireCheckout(editingMeeting.require_checkout);
      setStatus(editingMeeting.status);
    } else {
      setTitle('');
      setRoom('');
      setCheckinMode('basic_link');
      setRotationEnabled(false);
      setRotationIntervalSec(600);
      setCustomInterval('');
      setRotationGraceSec(60);
      setLat('');
      setLng('');
      setRadiusM(150);
      setAccuracyThresholdM(100);
      setOpensAt('');
      setLateAfterMin(15);
      setClosesAt('');
      setRequireCheckout(false);
      setStatus('active');
    }
  }, [open, editingMeeting]);

  if (!open) return null;

  const applyPreset = (preset: 'barebone' | 'rotating' | 'geofenced') => {
    setError('');
    if (preset === 'barebone') {
      setCheckinMode('basic_link');
      setRotationEnabled(false);
      setRotationIntervalSec(0);
      setCustomInterval('');
    } else if (preset === 'rotating') {
      setCheckinMode('rotating_link');
      setRotationEnabled(true);
      setRotationIntervalSec(600);
      setCustomInterval('');
      setRotationGraceSec(60);
    } else {
      setCheckinMode('location');
      setRotationEnabled(false);
      setRadiusM(150);
      setAccuracyThresholdM(100);
    }
  };

  const handleModeChange = (mode: CheckinMode) => {
    setCheckinMode(mode);
    if (mode === 'rotating_link' || mode === 'code' || mode === 'qr_strict') {
      setRotationEnabled(true);
      if (rotationIntervalSec < 15) setRotationIntervalSec(mode === 'code' ? 120 : 600);
    } else if (mode === 'basic_link') {
      setRotationEnabled(false);
    }
  };

  const handleCaptureLocation = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setError('Could not read GPS coordinates. Allow location access or enter coordinates manually.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError('Enter a meeting title.');
      return;
    }

    const parsedInterval = customInterval.trim()
      ? Number(customInterval.trim())
      : rotationIntervalSec;
    const isRotationRequired =
      checkinMode === 'rotating_link' || checkinMode === 'code' || checkinMode === 'qr_strict';
    const effectiveRotation = isRotationRequired ? true : rotationEnabled;
    if (effectiveRotation && (!Number.isFinite(parsedInterval) || parsedInterval < 15 || parsedInterval > 3600)) {
      setError('Rotation interval must be between 15 and 3600 seconds.');
      return;
    }

    const parsedLat = lat.trim() ? Number(lat.trim()) : null;
    const parsedLng = lng.trim() ? Number(lng.trim()) : null;
    if ((parsedLat != null && (Number.isNaN(parsedLat) || parsedLat < -90 || parsedLat > 90))) {
      setError('Latitude must be between -90 and 90.');
      return;
    }
    if ((parsedLng != null && (Number.isNaN(parsedLng) || parsedLng < -180 || parsedLng > 180))) {
      setError('Longitude must be between -180 and 180.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      await onSave(
        {
          title: title.trim(),
          room: room.trim(),
          checkin_mode: checkinMode,
          rotation_enabled: effectiveRotation,
          rotation_interval_sec: effectiveRotation ? Math.round(parsedInterval) : 0,
          rotation_grace_sec: effectiveRotation
            ? Math.max(0, Math.min(300, Math.round(rotationGraceSec || 0)))
            : 0,
          venue: {
            lat: parsedLat,
            lng: parsedLng,
            radius_m: radiusM,
            accuracy_threshold_m: accuracyThresholdM,
          },
          window: {
            opens_at: opensAt ? new Date(opensAt).toISOString() : '',
            late_after_min: lateAfterMin,
            closes_at: closesAt ? new Date(closesAt).toISOString() : '',
          },
          require_checkout: requireCheckout,
          status,
        },
        editingMeeting?.id ?? null,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save meeting.');
    } finally {
      setSaving(false);
    }
  };

  const showRotationFields =
    rotationEnabled ||
    checkinMode === 'rotating_link' ||
    checkinMode === 'code' ||
    checkinMode === 'qr_strict';
  const showLocationFields = checkinMode === 'location' || checkinMode === 'qr_strict';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end lg:items-center lg:justify-center bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={editingMeeting ? 'Edit meeting' : 'Create meeting'}
    >
      <div className="w-full lg:max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl lg:rounded-2xl bg-[#10151C] border border-slate-800/90 overflow-hidden">
        <div className="w-10 h-1 rounded-full bg-slate-700 mx-auto mt-3 lg:hidden" />

        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-800/80">
          <h2 className="text-lg font-semibold text-slate-50">
            {editingMeeting ? 'Edit meeting' : 'New meeting'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {/* Quick Presets */}
          {!editingMeeting && (
            <div className="space-y-2">
              <span className="text-xs font-medium text-slate-400">Quick preset</span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => applyPreset('barebone')}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-left text-xs font-medium border transition-colors cursor-pointer ${
                    checkinMode === 'basic_link' && !rotationEnabled
                      ? 'bg-teal-400/10 border-teal-400/60 text-teal-200'
                      : 'bg-[#090C10] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  Barebone Link (No Rotation)
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('rotating')}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-left text-xs font-medium border transition-colors cursor-pointer ${
                    checkinMode === 'rotating_link'
                      ? 'bg-teal-400/10 border-teal-400/60 text-teal-200'
                      : 'bg-[#090C10] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  Rotating Link
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('geofenced')}
                  className={`min-h-[44px] rounded-xl px-3 py-2 text-left text-xs font-medium border transition-colors cursor-pointer ${
                    checkinMode === 'location'
                      ? 'bg-teal-400/10 border-teal-400/60 text-teal-200'
                      : 'bg-[#090C10] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  Geofenced
                </button>
              </div>
            </div>
          )}

          {/* Core Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5 sm:col-span-2">
              <span className="text-xs font-medium text-slate-300">Meeting title</span>
              <input
                type="text"
                required
                maxLength={120}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Morning Radiology Briefing"
                className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Room or venue</span>
              <input
                type="text"
                maxLength={120}
                value={room}
                onChange={(e) => setRoom(e.target.value)}
                placeholder="Imaging Control Room B"
                className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3.5 text-sm text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Meeting status</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as MeetingStatus)}
                className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm text-slate-100 focus:outline-none focus:border-teal-400"
              >
                <option value="active">Active (accepting check-ins)</option>
                <option value="draft">Draft (hidden from check-in)</option>
                <option value="closed">Closed</option>
              </select>
            </label>
          </div>

          {/* Check-In Mode */}
          <div className="space-y-2.5 pt-4 border-t border-slate-800/70">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">Check-in tier</span>
              <select
                value={checkinMode}
                onChange={(e) => handleModeChange(e.target.value as CheckinMode)}
                className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm text-slate-100 focus:outline-none focus:border-teal-400"
              >
                {(Object.keys(MODE_LABELS) as CheckinMode[]).map((m) => (
                  <option key={m} value={m}>
                    {MODE_LABELS[m]}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-slate-400">{MODE_DESCRIPTIONS[checkinMode]}</p>
          </div>

          {/* Independent Rotation Settings */}
          <div className="space-y-3 pt-4 border-t border-slate-800/70">
            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-100">Link token rotation</div>
                <div className="text-xs text-slate-400">
                  Server-verified expiring token to prevent screenshot sharing
                </div>
              </div>
              <input
                type="checkbox"
                checked={showRotationFields}
                disabled={
                  checkinMode === 'rotating_link' ||
                  checkinMode === 'code' ||
                  checkinMode === 'qr_strict'
                }
                onChange={(e) => {
                  setRotationEnabled(e.target.checked);
                  if (e.target.checked && rotationIntervalSec < 15) setRotationIntervalSec(600);
                }}
                className="w-5 h-5 accent-teal-400 rounded cursor-pointer"
              />
            </label>

            {showRotationFields && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {INTERVAL_PRESETS.filter((p) => p.value > 0).map((preset) => (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => {
                        setRotationIntervalSec(preset.value);
                        setCustomInterval('');
                      }}
                      className={`min-h-[40px] px-3 rounded-lg text-xs font-medium font-mono tabular-nums border transition-colors cursor-pointer ${
                        !customInterval && rotationIntervalSec === preset.value
                          ? 'bg-teal-400 text-[#041614] border-teal-400'
                          : 'bg-[#090C10] text-slate-300 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs text-slate-400">Custom interval (sec)</span>
                    <input
                      type="number"
                      min={15}
                      max={3600}
                      placeholder={String(rotationIntervalSec)}
                      value={customInterval}
                      onChange={(e) => setCustomInterval(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
                    />
                  </label>
                  <label className="block space-y-1.5">
                    <span className="text-xs text-slate-400">Clock-skew grace (sec)</span>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      value={rotationGraceSec}
                      onChange={(e) => setRotationGraceSec(Number(e.target.value))}
                      className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-teal-400"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          {/* Geofence Settings */}
          {showLocationFields && (
            <div className="space-y-3 pt-4 border-t border-slate-800/70">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-100">Venue geofence</span>
                <button
                  type="button"
                  onClick={handleCaptureLocation}
                  disabled={locating}
                  className="min-h-[40px] flex items-center gap-1.5 px-3 rounded-lg bg-[#090C10] border border-slate-700 text-xs font-medium text-teal-300 hover:border-teal-400/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>{locating ? 'Locating...' : 'Use my GPS'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1.5">
                  <span className="text-xs text-slate-400">Latitude</span>
                  <input
                    type="number"
                    step="any"
                    value={lat}
                    onChange={(e) => setLat(e.target.value)}
                    placeholder="11.5564"
                    className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs text-slate-400">Longitude</span>
                  <input
                    type="number"
                    step="any"
                    value={lng}
                    onChange={(e) => setLng(e.target.value)}
                    placeholder="104.9282"
                    className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-teal-400"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs text-slate-400">Radius (meters)</span>
                  <input
                    type="number"
                    min={10}
                    max={5000}
                    value={radiusM}
                    onChange={(e) => setRadiusM(Number(e.target.value))}
                    className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </label>
                <label className="block space-y-1.5">
                  <span className="text-xs text-slate-400">Max GPS accuracy (m)</span>
                  <input
                    type="number"
                    min={10}
                    max={1000}
                    value={accuracyThresholdM}
                    onChange={(e) => setAccuracyThresholdM(Number(e.target.value))}
                    className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-teal-400"
                  />
                </label>
              </div>
              <p className="text-xs text-slate-400">
                Out-of-radius or denied GPS pings are soft-flagged as Needs review so no attendance is silently dropped.
              </p>
            </div>
          )}

          {/* Window & Checkout */}
          <div className="space-y-4 pt-4 border-t border-slate-800/70">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs text-slate-400">Opens at (optional)</span>
                <input
                  type="datetime-local"
                  value={opensAt}
                  onChange={(e) => setOpensAt(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-xs font-mono text-slate-100 focus:outline-none focus:border-teal-400"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-slate-400">Late after (min)</span>
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={lateAfterMin}
                  onChange={(e) => setLateAfterMin(Number(e.target.value))}
                  className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-sm font-mono tabular-nums text-slate-100 focus:outline-none focus:border-teal-400"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-slate-400">Closes at (optional)</span>
                <input
                  type="datetime-local"
                  value={closesAt}
                  onChange={(e) => setClosesAt(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl bg-[#090C10] border border-slate-800 px-3 text-xs font-mono text-slate-100 focus:outline-none focus:border-teal-400"
                />
              </label>
            </div>

            <label className="flex items-center justify-between gap-4 min-h-[44px] cursor-pointer">
              <div>
                <div className="text-sm font-medium text-slate-100">Require check-out</div>
                <div className="text-xs text-slate-400">
                  Independent toggle allowing attendees to record departure time in any mode
                </div>
              </div>
              <input
                type="checkbox"
                checked={requireCheckout}
                onChange={(e) => setRequireCheckout(e.target.checked)}
                className="w-5 h-5 accent-teal-400 rounded cursor-pointer"
              />
            </label>
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-950/40 border border-rose-500/30 px-4 py-3 text-xs text-rose-200"
            >
              {error}
            </div>
          )}
        </form>

        <div className="flex items-center justify-end gap-3 px-5 py-4 border-t border-slate-800/80 bg-[#10151C] pb-safe">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm font-medium text-slate-300 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={(e) => {
              const form = e.currentTarget.closest('[role="dialog"]')?.querySelector('form');
              form?.requestSubmit();
            }}
            className="min-h-[44px] px-5 rounded-xl bg-teal-400 text-sm font-semibold text-[#041614] hover:bg-teal-300 transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            {saving ? 'Saving...' : editingMeeting ? 'Save changes' : 'Create meeting'}
          </button>
        </div>
      </div>
    </div>
  );
};
