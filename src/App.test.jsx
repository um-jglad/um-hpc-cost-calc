/* @vitest-environment jsdom */

import React from 'react';
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import App from './App.jsx';

const clickButtonByText = async (container, labelText) => {
  const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent?.includes(labelText));
  if (!button) {
    throw new Error(`Button with text containing "${labelText}" was not found.`);
  }

  await act(async () => {
    button.click();
  });
};

const setControlValue = (element, value) => {
  const prototype = Object.getPrototypeOf(element);
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value');
  descriptor.set.call(element, value);
  element.dispatchEvent(new Event('input', { bubbles: true }));
  element.dispatchEvent(new Event('change', { bubbles: true }));
};

const installBrowserMocks = () => {
  const localStorageMock = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {}
  };
  Object.defineProperty(window, 'localStorage', {
    value: localStorageMock,
    configurable: true
  });
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorageMock,
    configurable: true
  });

  Object.defineProperty(window, 'matchMedia', {
    value: () => ({
      matches: false,
      media: '',
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false
    }),
    configurable: true
  });
};

describe('App SBATCH import cluster reparse', () => {
  let container;
  let root;

  beforeEach(async () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;

    installBrowserMocks();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(<App />);
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    container = null;
    root = null;
  });

  it('does not throw when the SLURM script scroll timer fires after unmount', async () => {
    const errors = [];
    const onError = (event) => errors.push(event.error ?? event);
    window.addEventListener('error', onError);
    process.on('uncaughtException', onError);

    try {
      await clickButtonByText(container, 'Show SLURM Script');
      await act(async () => {
        root.unmount();
      });
      // Outlast the 150 ms scroll delay in handleSbatchToggle
      await new Promise((resolve) => setTimeout(resolve, 250));
    } finally {
      window.removeEventListener('error', onError);
      process.off('uncaughtException', onError);
      // afterEach unmounts again; give it a fresh root
      root = createRoot(container);
    }

    expect(errors).toEqual([]);
  });

  it('reparses imported header values when switching clusters instead of resetting defaults', async () => {
    const clusterInput = container.querySelector('#cluster');
    const partitionInput = container.querySelector('#partition');
    const coresInput = container.querySelector('#cores');

    await clickButtonByText(container, 'Show Import Tool');

    const sbatchInput = container.querySelector('#sbatchHeaderInput');
    const header = [
      '#SBATCH --partition=spgpu',
      '#SBATCH --cpus-per-gpu=4',
      '#SBATCH --gpus=1',
      '#SBATCH --mem=32G',
      '#SBATCH --time=01:00:00'
    ].join('\n');

    await act(async () => {
      setControlValue(sbatchInput, header);
    });

    await clickButtonByText(container, 'Parse Header');

    expect(clusterInput.value).toBe('greatlakes');
    expect(partitionInput.value).toBe('spgpu');
    expect(coresInput.value).toBe('4');

    await act(async () => {
      setControlValue(clusterInput, 'armis2');
    });

    expect(clusterInput.value).toBe('armis2');
    expect(partitionInput.value).toBe('gpu');
    expect(coresInput.value).toBe('4');
    expect(container.textContent).toContain('Partition "spgpu" is unavailable on Armis2; using gpu.');
  });

  it('retains imported unsupported directives and script commands in the generated example', async () => {
    await clickButtonByText(container, 'Show Import Tool');

    const sbatchInput = container.querySelector('#sbatchHeaderInput');
    const importedScript = [
      '#!/bin/bash',
      '#SBATCH --partition=standard',
      '#SBATCH --cpus-per-task=2',
      '#SBATCH --mem=16G',
      '#SBATCH --time=00:20:00',
      '#SBATCH --account=my_project',
      'module load python/3.11',
      'python run.py'
    ].join('\n');

    await act(async () => {
      setControlValue(sbatchInput, importedScript);
    });

    await clickButtonByText(container, 'Parse Header');
    await clickButtonByText(container, 'Show SLURM Script');

    expect(container.textContent).toContain('#SBATCH --account=my_project');
    expect(container.textContent).toContain('module load python/3.11');
    expect(container.textContent).toContain('python run.py');
    expect(container.textContent).not.toContain('YOUR_ACCOUNT');
    expect(container.textContent).toContain('Retained 3 non-SBATCH line(s) in the generated script example.');
    expect(container.textContent).toContain('Retained 1 unsupported SBATCH directive(s) in the generated script example (not used for estimation).');
  });

  it('sets job type to multicore for imported multi-core requests on standard partition', async () => {
    await clickButtonByText(container, 'Show Import Tool');

    const jobTypeInput = container.querySelector('#jobType');
    const sbatchInput = container.querySelector('#sbatchHeaderInput');
    const importedScript = [
      '#SBATCH --job-name=bs_simple',
      '#SBATCH --output=logs/%x/%j.out',
      '#SBATCH --partition=standard',
      '#SBATCH --cpus-per-task=1',
      '#SBATCH --ntasks=4',
      '#SBATCH --time=00:05:00',
      '#SBATCH --mem=1g',
      '#SBATCH --mail-type=ALL'
    ].join('\n');

    await act(async () => {
      setControlValue(sbatchInput, importedScript);
    });

    await clickButtonByText(container, 'Parse Header');
    expect(jobTypeInput.value).toBe('multicore');
    expect(container.textContent).not.toContain('⚠️ Standard jobs are limited to 1 core.');

    await clickButtonByText(container, 'Show SLURM Script');
    // Resource directives must be preserved verbatim from the import
    expect(container.textContent).toContain('#SBATCH --ntasks=4');
    expect(container.textContent).toContain('#SBATCH --cpus-per-task=1');
    expect(container.textContent).not.toContain('#SBATCH --ntasks=1');
    expect(container.textContent).not.toContain('#SBATCH --cpus-per-task=4');
    expect(container.textContent).toContain('#SBATCH --mem=1g');
    expect(container.textContent).not.toContain('#SBATCH --mem=1G');
  });

  it('preserves complex GPU resource directives verbatim in generated script', async () => {
    await clickButtonByText(container, 'Show Import Tool');

    const sbatchInput = container.querySelector('#sbatchHeaderInput');
    const importedScript = [
      '#SBATCH --partition=gpu',
      '#SBATCH --ntasks-per-gpu=4',
      '#SBATCH --cpus-per-task=2',
      '#SBATCH --mem-per-cpu=4g',
      '#SBATCH --gpus=2',
      '#SBATCH --time=00:05:00'
    ].join('\n');

    await act(async () => {
      setControlValue(sbatchInput, importedScript);
    });

    await clickButtonByText(container, 'Parse Header');
    await clickButtonByText(container, 'Show SLURM Script');

    // All original resource directives must appear verbatim
    expect(container.textContent).toContain('#SBATCH --ntasks-per-gpu=4');
    expect(container.textContent).toContain('#SBATCH --cpus-per-task=2');
    expect(container.textContent).toContain('#SBATCH --mem-per-cpu=4g');
    expect(container.textContent).toContain('#SBATCH --gpus=2');
    // Must NOT emit translated normalized forms
    expect(container.textContent).not.toContain('#SBATCH --ntasks=1');
    expect(container.textContent).not.toContain('#SBATCH --cpus-per-task=16');
    expect(container.textContent).not.toContain('#SBATCH --mem=64G');
    expect(container.textContent).not.toContain('#SBATCH --gres=gpu:2');
  });
});

describe('App share links and copy summary', () => {
  let container;
  let root;
  let clipboardWrites;

  const render = async (search = '') => {
    window.history.replaceState({}, '', `/${search}`);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <React.StrictMode>
          <App />
        </React.StrictMode>
      );
    });
  };

  const unmount = async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  };

  const clickExactButton = async (label) => {
    const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === label);
    if (!button) throw new Error(`Button "${label}" was not found.`);
    await act(async () => {
      button.click();
    });
  };

  const buttonLabels = () => Array.from(container.querySelectorAll('button')).map((b) => b.textContent);

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    installBrowserMocks();
    clipboardWrites = [];
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { clipboardWrites.push(text); } },
      configurable: true
    });
  });

  afterEach(async () => {
    await unmount();
    window.history.replaceState({}, '', '/');
  });

  const GPU_ARRAY_QUERY =
    '?cluster=armis2&partition=gpu&type=array&cores=8&mem=24&gpus=2&gpuType=titanv&time=0-02:30:00&array=10';

  it('loads the form from share-link query params without resetting to partition defaults', async () => {
    await render(GPU_ARRAY_QUERY);

    expect(container.querySelector('#cluster').value).toBe('armis2');
    expect(container.querySelector('#partition').value).toBe('gpu');
    expect(container.querySelector('#jobType').value).toBe('array');
    expect(container.querySelector('#gpuType').value).toBe('titanv');
    expect(container.querySelector('#cores').value).toBe('8');
    expect(container.querySelector('#memory').value).toBe('24');
    expect(container.querySelector('#gpus').value).toBe('2');
    expect(container.querySelector('#hours').value).toBe('2');
    expect(container.querySelector('#minutes').value).toBe('30');
    expect(container.querySelector('#arrayJobCount').value).toBe('10');
  });

  it('resets to partition defaults once the user changes the partition after loading a link', async () => {
    await render('?cluster=greatlakes&partition=standard&type=multicore&cores=4&mem=28');
    expect(container.querySelector('#cores').value).toBe('4');

    await act(async () => {
      setControlValue(container.querySelector('#partition'), 'debug');
    });

    expect(container.querySelector('#partition').value).toBe('debug');
    expect(container.querySelector('#cores').value).toBe('1');
  });

  it('ignores an invalid share link and shows the normal defaults', async () => {
    await render('?cluster=bogus&partition=nope&cores=99');

    expect(container.querySelector('#cluster').value).toBe('greatlakes');
    expect(container.querySelector('#cores').value).toBe('1');
    expect(container.querySelector('#hours').value).toBe('1');
  });

  it('copies a plain-text summary containing a restorable link', async () => {
    await render('?cluster=greatlakes&partition=standard&type=multicore&cores=4&mem=28&time=0-01:30:00');

    await clickButtonByText(container, 'Copy summary');

    expect(clipboardWrites).toHaveLength(1);
    expect(clipboardWrites[0]).toContain('Estimated job cost: $');
    expect(clipboardWrites[0]).toContain('Cores: 4');
    expect(clipboardWrites[0]).toContain(`${import.meta.env.BASE_URL}?`);
    expect(clipboardWrites[0]).toContain('cores=4');
    expect(buttonLabels()).toContain('Copied!');
  });

  it('copies a markdown summary', async () => {
    await render('?cluster=greatlakes&partition=standard&type=multicore&cores=4&mem=28');

    await clickButtonByText(container, 'Copy as Markdown');

    expect(clipboardWrites).toHaveLength(1);
    expect(clipboardWrites[0]).toContain('### Estimated Job Cost: $');
    expect(clipboardWrites[0]).toContain('| Cores | 4 |');
  });

  it('keeps summary copy feedback separate from the SLURM script Copy button', async () => {
    await render('');
    await clickButtonByText(container, 'Show SLURM Script');

    await clickButtonByText(container, 'Copy summary');
    expect(buttonLabels().filter((label) => label === 'Copied!')).toHaveLength(1);
    expect(buttonLabels()).toContain('Copy');
    expect(buttonLabels()).toContain('Copy as Markdown');

    await unmount();
    await render('');
    await clickButtonByText(container, 'Show SLURM Script');
    await clickExactButton('Copy');
    expect(buttonLabels()).toContain('Copy summary');
    expect(buttonLabels()).toContain('Copy as Markdown');
  });

  it('produces a link that reproduces the same cost when opened', async () => {
    await render(GPU_ARRAY_QUERY);
    const originalCost = container.querySelector('.cost-display').textContent;

    await clickButtonByText(container, 'Copy as Markdown');
    const link = clipboardWrites[0].match(/\]\((http[^)]+)\)/)[1];
    const { pathname, search } = new URL(link);
    expect(pathname).toBe(import.meta.env.BASE_URL);

    await unmount();
    await render(search);

    expect(container.querySelector('.cost-display').textContent).toBe(originalCost);
    expect(container.querySelector('#gpuType').value).toBe('titanv');
    expect(container.querySelector('#arrayJobCount').value).toBe('10');
  });
});
