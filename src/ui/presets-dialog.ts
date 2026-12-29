import type { DevicePreset } from '../types/device';
import { el } from './dom';
import { createIcon } from './icons';
import { parsePresetImport } from '../utils/presets';

export interface PresetsDialogCallbacks {
  onExport(): void;
  onImportMerge(devices: DevicePreset[]): void;
  onImportReplace(devices: DevicePreset[]): void;
  onDismiss(): void;
}

/**
 * Device preset import/export dialog: downloads the current devices as
 * versioned JSON, and imports a presets file with strict validation before
 * offering Merge (add non-duplicates) or Replace (overwrite all).
 * Built with DOM APIs only; parse results are set via textContent.
 */
export function openPresetsDialog(callbacks: PresetsDialogCallbacks): void {
  const dialog = document.createElement('dialog');
  dialog.className =
    'w-80 rounded-sm border border-zinc-300 bg-white p-4 text-sm text-zinc-900 backdrop:bg-black/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

  const headingRow = el('div', 'mb-3 flex items-center justify-between');
  headingRow.append(el('h2', 'text-sm font-semibold', 'Device presets'));
  const closeBtn = el('button', 'icon-btn -mr-1');
  closeBtn.type = 'button';
  closeBtn.title = 'Close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.append(createIcon('close'));
  closeBtn.addEventListener('click', () => dialog.close());
  headingRow.append(closeBtn);

  // ── Export ────────────────────────────────────────────────────────────────
  const exportSection = el('div', 'mb-4');
  exportSection.append(
    el('p', 'mb-1 text-xs font-medium text-zinc-500 dark:text-zinc-400', 'Export'),
    el('p', 'mb-2 text-xs text-zinc-500 dark:text-zinc-400', 'Download the current devices as versioned JSON.'),
  );
  const exportBtn = el('button', 'btn', 'Export JSON');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', () => callbacks.onExport());
  exportSection.append(exportBtn);

  // ── Import ────────────────────────────────────────────────────────────────
  const importSection = el('div');
  importSection.append(
    el('p', 'mb-1 text-xs font-medium text-zinc-500 dark:text-zinc-400', 'Import'),
    el('p', 'mb-2 text-xs text-zinc-500 dark:text-zinc-400', 'Load a Resporeview presets JSON file (v1 schema).'),
  );

  const fileInput = el(
    'input',
    'field w-full file:mr-2 file:rounded-sm file:border-0 file:bg-zinc-100 file:px-2 file:py-1 file:text-xs dark:file:bg-zinc-800 dark:file:text-zinc-200',
  );
  fileInput.type = 'file';
  fileInput.accept = '.json,application/json';
  fileInput.setAttribute('aria-label', 'Presets JSON file');

  const status = el('p', 'mb-2 hidden text-xs');
  status.setAttribute('role', 'status');

  const actions = el('div', 'flex justify-end gap-2');
  const mergeBtn = el('button', 'btn', 'Merge');
  mergeBtn.type = 'button';
  mergeBtn.disabled = true;
  mergeBtn.title = 'Add devices that do not already exist';
  const replaceBtn = el('button', 'btn btn-active', 'Replace');
  replaceBtn.type = 'button';
  replaceBtn.disabled = true;
  replaceBtn.title = 'Overwrite the device list with the imported presets';
  actions.append(mergeBtn, replaceBtn);
  importSection.append(fileInput, status, actions);

  let parsed: DevicePreset[] | null = null;

  function setStatus(message: string, kind: 'ok' | 'error'): void {
    status.textContent = message;
    status.classList.remove('hidden');
    status.classList.toggle('text-red-600', kind === 'error');
    status.classList.toggle('dark:text-red-400', kind === 'error');
    status.classList.toggle('text-emerald-700', kind === 'ok');
    status.classList.toggle('dark:text-emerald-400', kind === 'ok');
  }

  function resetImport(): void {
    parsed = null;
    mergeBtn.disabled = true;
    replaceBtn.disabled = true;
  }

  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    resetImport();
    if (!file) return;
    void file
      .text()
      .then((text) => {
        const result = parsePresetImport(text);
        if (result.ok) {
          parsed = result.devices;
          setStatus(
            `${result.devices.length} device(s) found. Merge adds new ones, Replace overwrites all.`,
            'ok',
          );
          mergeBtn.disabled = false;
          replaceBtn.disabled = false;
        } else {
          setStatus(result.message, 'error');
        }
      })
      .catch(() => setStatus('Could not read the selected file.', 'error'))
      .finally(() => {
        fileInput.value = ''; // allow re-selecting the same file
      });
  });

  mergeBtn.addEventListener('click', () => {
    if (!parsed) return;
    const devices = parsed;
    dialog.close();
    callbacks.onImportMerge(devices);
  });

  replaceBtn.addEventListener('click', () => {
    if (!parsed) return;
    const devices = parsed;
    dialog.close();
    callbacks.onImportReplace(devices);
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close(); // backdrop click
  });
  dialog.addEventListener('close', () => {
    callbacks.onDismiss();
    dialog.remove();
  });

  dialog.append(headingRow, exportSection, importSection);
  document.body.append(dialog);
  dialog.showModal();
}
