import { describe, expect, it } from 'vitest';
import { formatCostSummary } from './costSummary';

const URL_ = 'https://example.org/um-hpc-cost-calc/?cluster=greatlakes&partition=standard';

const standardJob = {
  total: 4.2,
  jobType: 'multicore',
  clusterLabel: 'Great Lakes',
  partitionName: 'Standard',
  runtime: '1h 30m',
  cores: 4,
  memory: 28,
  hasGPU: false,
  gpus: 0,
  arrayJobCount: 1,
  totalMinutes: 90,
  url: URL_
};

describe('formatCostSummary (text)', () => {
  const out = formatCostSummary({ ...standardJob, format: 'text' });

  it('leads with the cost headline', () => {
    expect(out.split('\n')[0]).toBe('Estimated job cost: $4.20');
  });

  it('lists each breakdown row as "Label: value"', () => {
    expect(out).toContain('Job type: Multicore');
    expect(out).toContain('Cluster: Great Lakes');
    expect(out).toContain('Partition: Standard');
    expect(out).toContain('Runtime: 1h 30m');
    expect(out).toContain('Cores: 4');
    expect(out).toContain('Memory: 28 GB');
    expect(out).toContain('Total minutes: 90.00');
  });

  it('omits GPU and array rows for plain CPU jobs', () => {
    expect(out).not.toContain('GPUs:');
    expect(out).not.toContain('Array jobs:');
    expect(out).not.toContain('Cost per job:');
  });

  it('includes the caveat and the link', () => {
    expect(out).toContain('maximum cost estimate');
    expect(out).toContain(URL_);
  });
});

describe('formatCostSummary (markdown)', () => {
  const out = formatCostSummary({ ...standardJob, format: 'markdown' });

  it('has a heading with the cost', () => {
    expect(out.split('\n')[0]).toBe('### Estimated Job Cost: $4.20');
  });

  it('renders the breakdown as a table', () => {
    expect(out).toContain('| Item | Value |');
    expect(out).toContain('| --- | --- |');
    expect(out).toContain('| Cluster | Great Lakes |');
    expect(out).toContain('| Memory | 28 GB |');
    expect(out).toContain('| Total minutes | 90.00 |');
  });

  it('includes the caveat in italics and a markdown link', () => {
    expect(out).toMatch(/_This is the maximum cost estimate[^_]*_/);
    expect(out).toContain(`[Open in the calculator](${URL_})`);
  });
});

describe('formatCostSummary conditional rows', () => {
  it('includes GPUs when the partition has GPUs', () => {
    const out = formatCostSummary({ ...standardJob, format: 'text', hasGPU: true, gpus: 2 });
    expect(out).toContain('GPUs: 2');
  });

  it('includes array count and per-job cost for array jobs', () => {
    const out = formatCostSummary({ ...standardJob, format: 'text', jobType: 'array', arrayJobCount: 4, total: 4.2 });
    expect(out).toContain('Job type: Array');
    expect(out).toContain('Array jobs: 4');
    expect(out).toContain('Cost per job: $1.050000');
  });

  it('labels a single-core job', () => {
    const out = formatCostSummary({ ...standardJob, format: 'markdown', jobType: 'standard' });
    expect(out).toContain('| Job type | Single Core |');
  });

  it('throws on an unknown format', () => {
    expect(() => formatCostSummary({ ...standardJob, format: 'html' })).toThrow();
  });
});
