import { describe, expect, it } from 'vitest';
import { buildShareUrl, parseShareParams } from './shareUrl';

const CONFIG = {
  greatlakes: {
    label: 'Great Lakes',
    partitions: {
      standard: { name: 'Standard', defaultCores: 1, defaultMemoryPerCore: 7, maxCores: 36, maxMemory: 180, hasGPU: false },
      gpu: { name: 'GPU', defaultCores: 20, defaultMemoryPerCore: 5, maxCores: 40, maxMemory: 370, hasGPU: true }
    }
  },
  armis2: {
    label: 'Armis2',
    partitions: {
      standard: { name: 'Standard', defaultCores: 1, defaultMemoryPerCore: 7, maxCores: 36, maxMemory: 180, hasGPU: false },
      gpu: {
        name: 'GPU',
        defaultCores: 5,
        defaultMemoryPerCore: 3,
        maxCores: 40,
        maxMemory: 184,
        hasGPU: true,
        gpuTypes: {
          v100: { label: 'V100', maxCores: 40, maxMemory: 184 },
          titanv: { label: 'Titan V', maxCores: 16, maxMemory: 123 }
        },
        defaultGpuType: 'v100'
      }
    }
  }
};

const BASE = 'https://example.org/um-hpc-cost-calc/';

const baseState = {
  cluster: 'greatlakes',
  partition: 'standard',
  jobType: 'multicore',
  cores: 4,
  memory: 28,
  gpus: 0,
  gpuType: '',
  totalMinutes: 90,
  arrayJobCount: 1
};

describe('buildShareUrl', () => {
  it('writes the core fields as query params on the base URL', () => {
    const url = new URL(buildShareUrl(baseState, BASE));
    expect(url.origin + url.pathname).toBe(BASE);
    expect(url.searchParams.get('cluster')).toBe('greatlakes');
    expect(url.searchParams.get('partition')).toBe('standard');
    expect(url.searchParams.get('type')).toBe('multicore');
    expect(url.searchParams.get('cores')).toBe('4');
    expect(url.searchParams.get('mem')).toBe('28');
    expect(url.searchParams.get('time')).toBe('0-01:30:00');
  });

  it('omits gpuType, array when not applicable', () => {
    const url = new URL(buildShareUrl(baseState, BASE));
    expect(url.searchParams.has('gpuType')).toBe(false);
    expect(url.searchParams.has('array')).toBe(false);
  });

  it('includes gpus, gpuType and array when set', () => {
    const url = new URL(
      buildShareUrl(
        { ...baseState, cluster: 'armis2', partition: 'gpu', jobType: 'array', gpus: 2, gpuType: 'titanv', arrayJobCount: 50 },
        BASE
      )
    );
    expect(url.searchParams.get('gpus')).toBe('2');
    expect(url.searchParams.get('gpuType')).toBe('titanv');
    expect(url.searchParams.get('array')).toBe('50');
  });

  it('encodes fractional minutes as whole seconds', () => {
    const url = new URL(buildShareUrl({ ...baseState, totalMinutes: 1.5 }, BASE));
    expect(url.searchParams.get('time')).toBe('0-00:01:30');
  });

  it('encodes multi-day runtimes', () => {
    const url = new URL(buildShareUrl({ ...baseState, totalMinutes: 2 * 24 * 60 + 3 * 60 }, BASE));
    expect(url.searchParams.get('time')).toBe('2-03:00:00');
  });
});

describe('parseShareParams', () => {
  it('returns null when there is no query string', () => {
    expect(parseShareParams('', CONFIG)).toBeNull();
  });

  it('returns null when cluster or partition is missing or unknown', () => {
    expect(parseShareParams('?partition=standard', CONFIG)).toBeNull();
    expect(parseShareParams('?cluster=greatlakes', CONFIG)).toBeNull();
    expect(parseShareParams('?cluster=nope&partition=standard', CONFIG)).toBeNull();
    expect(parseShareParams('?cluster=greatlakes&partition=nope', CONFIG)).toBeNull();
  });

  it('does not treat inherited object keys as clusters or partitions', () => {
    expect(parseShareParams('?cluster=__proto__&partition=standard', CONFIG)).toBeNull();
    expect(parseShareParams('?cluster=greatlakes&partition=constructor', CONFIG)).toBeNull();
  });

  it('round-trips each job type', () => {
    const states = [
      { ...baseState, jobType: 'standard', cores: 1, memory: 7, totalMinutes: 60 },
      baseState,
      { ...baseState, jobType: 'array', arrayJobCount: 100, totalMinutes: 30 },
      { ...baseState, cluster: 'greatlakes', partition: 'gpu', gpus: 2, cores: 20, memory: 100, totalMinutes: 125 },
      { ...baseState, cluster: 'armis2', partition: 'gpu', gpus: 1, gpuType: 'titanv', cores: 8, memory: 24, totalMinutes: 61.5 }
    ];
    for (const state of states) {
      const parsed = parseShareParams(new URL(buildShareUrl(state, BASE)).search, CONFIG);
      expect(parsed.cluster).toBe(state.cluster);
      expect(parsed.partition).toBe(state.partition);
      expect(parsed.jobType).toBe(state.jobType);
      expect(parsed.cores).toBe(state.cores);
      expect(parsed.memory).toBe(state.memory);
      expect(parsed.gpus).toBe(state.gpus);
      expect(parsed.gpuType).toBe(state.gpuType);
      expect(parsed.arrayJobCount).toBe(state.jobType === 'array' ? state.arrayJobCount : 1);
      const parsedMinutes = parsed.days * 24 * 60 + parsed.hours * 60 + parsed.minutes + parsed.seconds / 60;
      expect(parsedMinutes).toBeCloseTo(state.totalMinutes, 5);
    }
  });

  it('splits time into days/hours/minutes/seconds', () => {
    const parsed = parseShareParams('?cluster=greatlakes&partition=standard&time=2-03:04:05', CONFIG);
    expect([parsed.days, parsed.hours, parsed.minutes, parsed.seconds]).toEqual([2, 3, 4, 5]);
  });

  it('fills partition defaults for omitted fields', () => {
    const parsed = parseShareParams('?cluster=greatlakes&partition=gpu&type=multicore', CONFIG);
    expect(parsed.cores).toBe(20);
    expect(parsed.memory).toBe(100);
    expect(parsed.gpus).toBe(1);
    expect([parsed.days, parsed.hours, parsed.minutes, parsed.seconds]).toEqual([0, 1, 0, 0]);
  });

  it('defaults single core jobs to 1 core', () => {
    const parsed = parseShareParams('?cluster=greatlakes&partition=gpu&type=standard', CONFIG);
    expect(parsed.cores).toBe(1);
    expect(parsed.memory).toBe(5);
  });

  it('defaults an unspecified job type to standard', () => {
    expect(parseShareParams('?cluster=greatlakes&partition=standard', CONFIG).jobType).toBe('standard');
  });

  it('ignores an unknown job type', () => {
    expect(parseShareParams('?cluster=greatlakes&partition=standard&type=bogus', CONFIG).jobType).toBe('standard');
  });

  it('ignores invalid numbers and falls back to defaults', () => {
    const parsed = parseShareParams('?cluster=greatlakes&partition=standard&type=multicore&cores=abc&mem=-4&time=garbage', CONFIG);
    expect(parsed.cores).toBe(CONFIG.greatlakes.partitions.standard.defaultCores);
    expect(parsed.memory).toBe(7);
    expect([parsed.days, parsed.hours, parsed.minutes, parsed.seconds]).toEqual([0, 1, 0, 0]);
  });

  it('rejects partially numeric values instead of truncating them', () => {
    const parsed = parseShareParams(
      '?cluster=greatlakes&partition=standard&type=array&cores=4junk&mem=28GB&array=10tasks',
      CONFIG
    );
    expect(parsed.cores).toBe(CONFIG.greatlakes.partitions.standard.defaultCores);
    expect(parsed.memory).toBe(7);
    expect(parsed.arrayJobCount).toBe(1);
  });

  it('rejects array counts beyond the safe integer range', () => {
    for (const digits of [20, 400]) {
      const parsed = parseShareParams(`?cluster=greatlakes&partition=standard&type=array&array=${'9'.repeat(digits)}`, CONFIG);
      expect(parsed.arrayJobCount).toBe(1);
    }
  });

  it('falls back to the default runtime when time is too large to be finite', () => {
    const parsed = parseShareParams(`?cluster=greatlakes&partition=standard&time=${'9'.repeat(400)}`, CONFIG);
    expect([parsed.days, parsed.hours, parsed.minutes, parsed.seconds]).toEqual([0, 1, 0, 0]);
  });

  it('forces standard jobs to one core even when cores is supplied', () => {
    const parsed = parseShareParams('?cluster=greatlakes&partition=standard&type=standard&cores=4&mem=20', CONFIG);
    expect(parsed.cores).toBe(1);
    expect(parsed.memory).toBe(20);
  });

  it('clamps cores and memory to partition limits', () => {
    const parsed = parseShareParams('?cluster=greatlakes&partition=standard&type=multicore&cores=9999&mem=99999', CONFIG);
    expect(parsed.cores).toBe(36);
    expect(parsed.memory).toBe(180);
  });

  it('clamps cores and memory to the GPU-type limits on Armis2', () => {
    const parsed = parseShareParams('?cluster=armis2&partition=gpu&type=multicore&gpuType=titanv&cores=40&mem=184', CONFIG);
    expect(parsed.gpuType).toBe('titanv');
    expect(parsed.cores).toBe(16);
    expect(parsed.memory).toBe(123);
  });

  it('rejects an unknown gpuType and uses the partition default', () => {
    const armis = parseShareParams('?cluster=armis2&partition=gpu&gpuType=h100', CONFIG);
    expect(armis.gpuType).toBe('v100');
    const gl = parseShareParams('?cluster=greatlakes&partition=gpu&gpuType=v100', CONFIG);
    expect(gl.gpuType).toBe('');
  });

  it('forces gpus to 0 on non-GPU partitions', () => {
    expect(parseShareParams('?cluster=greatlakes&partition=standard&gpus=3', CONFIG).gpus).toBe(0);
  });

  it('allows gpus=0 on GPU partitions', () => {
    expect(parseShareParams('?cluster=greatlakes&partition=gpu&gpus=0', CONFIG).gpus).toBe(0);
  });

  it('only uses array count for array jobs', () => {
    expect(parseShareParams('?cluster=greatlakes&partition=standard&type=array&array=25', CONFIG).arrayJobCount).toBe(25);
    expect(parseShareParams('?cluster=greatlakes&partition=standard&type=multicore&array=25', CONFIG).arrayJobCount).toBe(1);
    expect(parseShareParams('?cluster=greatlakes&partition=standard&type=array&array=0', CONFIG).arrayJobCount).toBe(1);
  });
});
