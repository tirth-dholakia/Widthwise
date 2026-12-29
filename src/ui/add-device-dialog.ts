import type { DeviceCategory, DevicePreset } from '../types/device';
import { el } from './dom';
import { createIcon } from './icons';
import { MAX_DEVICE_SIZE, MIN_DEVICE_SIZE, parseDeviceInput } from '../utils/device';

const QUICK_PRESETS: Array<{ name: string; width: number; height: number; category: DeviceCategory }> = [
  { name: 'Mobile', width: 390, height: 844, category: 'mobile' },
  { name: 'Tablet', width: 768, height: 1024, category: 'tablet' },
  { name: 'Laptop', width: 1280, height: 800, category: 'desktop' },
  { name: 'Desktop', width: 1440, height: 900, category: 'desktop' },
];

/**
 * Compact modal dialog with top-aligned labels for Name / Width / Height and
 * preset quick-picks. Built with DOM APIs only; validation messages are set
 * via textContent. Quick-picks also pick the device category; editing the
 * size fields manually falls back to inferring it from the width.
 */
export function openAddDeviceDialog(
  onAdd: (device: DevicePreset) => void,
  onDismiss?: () => void,
): void {
  const dialog = document.createElement('dialog');
  dialog.className =
    'w-72 rounded-sm border border-zinc-300 bg-white p-4 text-sm text-zinc-900 backdrop:bg-black/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';

  const headingRow = el('div', 'mb-3 flex items-center justify-between');
  headingRow.append(el('h2', 'text-sm font-semibold', 'Add device'));
  const closeBtn = el('button', 'icon-btn -mr-1');
  closeBtn.type = 'button';
  closeBtn.title = 'Close';
  closeBtn.setAttribute('aria-label', 'Close');
  closeBtn.append(createIcon('close'));
  closeBtn.addEventListener('click', () => dialog.close());
  headingRow.append(closeBtn);

  const form = document.createElement('form');
  form.setAttribute('novalidate', ''); // validation is handled by parseDeviceInput

  function field(labelText: string, type: 'text' | 'number', placeholder: string): HTMLInputElement {
    const label = el('label', 'mb-3 block');
    const caption = el('span', 'mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400', labelText);
    const input = el('input', 'field w-full');
    input.type = type;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', labelText);
    if (type === 'number') {
      input.min = String(MIN_DEVICE_SIZE);
      input.max = String(MAX_DEVICE_SIZE);
      input.step = '1';
    }
    label.append(caption, input);
    form.append(label);
    return input;
  }

  const nameField = field('Name', 'text', 'My phone');
  const widthField = field('Width (px)', 'number', '390');
  const heightField = field('Height (px)', 'number', '844');

  // Category picked via quick-pick; manual size edits fall back to inference.
  let selectedCategory: DeviceCategory | undefined;
  widthField.addEventListener('input', () => {
    selectedCategory = undefined;
  });
  heightField.addEventListener('input', () => {
    selectedCategory = undefined;
  });

  const errorLine = el('p', 'mb-3 hidden text-xs text-red-600 dark:text-red-400');
  errorLine.setAttribute('role', 'alert');
  form.append(errorLine);

  const quickWrap = el('div', 'mb-1');
  quickWrap.append(el('span', 'mb-1 block text-xs font-medium text-zinc-500 dark:text-zinc-400', 'Quick picks'));
  const quickRow = el('div', 'flex flex-wrap gap-1');
  for (const preset of QUICK_PRESETS) {
    const pick = el('button', 'btn', preset.name);
    pick.type = 'button';
    pick.addEventListener('click', () => {
      nameField.value = preset.name;
      widthField.value = String(preset.width);
      heightField.value = String(preset.height);
      selectedCategory = preset.category;
      errorLine.classList.add('hidden');
    });
    quickRow.append(pick);
  }
  quickWrap.append(quickRow);
  form.append(quickWrap);

  const footer = el('div', 'mt-4 flex justify-end gap-2');
  const cancelBtn = el('button', 'btn', 'Cancel');
  cancelBtn.type = 'button';
  cancelBtn.addEventListener('click', () => dialog.close());
  const addBtn = el('button', 'btn btn-active', 'Add');
  addBtn.type = 'submit';
  footer.append(cancelBtn, addBtn);
  form.append(footer);

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const parsed = parseDeviceInput(nameField.value, widthField.value, heightField.value, selectedCategory);
    if (!parsed.ok) {
      errorLine.textContent = parsed.message;
      errorLine.classList.remove('hidden');
      return;
    }
    onAdd(parsed.device);
    dialog.close();
  });

  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close(); // backdrop click
  });
  dialog.addEventListener('close', () => {
    onDismiss?.();
    dialog.remove();
  });

  dialog.append(headingRow, form);
  document.body.append(dialog);
  dialog.showModal();
  nameField.focus();
  nameField.select();
}
