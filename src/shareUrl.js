import { parseTimeDirectiveToSeconds } from './sbatchParser';

const JOB_TYPES = ['standard', 'multicore', 'array'];
const MAX_GPUS = 5;
const DEFAULT_RUNTIME_SECONDS = 60 * 60;

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const pad2 = (n) => String(n).padStart(2, '0');

// Share links are hand-editable, so unlike #SBATCH parsing we require the whole
// value to be a positive safe integer ("4junk" and "1e400" are rejected).
const parseStrictPositiveInteger = (raw) => {
  if (raw === null || !/^\d+$/.test(raw.trim())) return null;
  const num = Number(raw.trim());
  return Number.isSafeInteger(num) && num > 0 ? num : null;
};

const formatSlurmTime = (totalSeconds) => {
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}-${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`;
};

/**
 * Build a link that reopens the calculator with the given (already clamped) inputs.
 * `baseUrl` must be absolute, e.g. "https://host/um-hpc-cost-calc/".
 */
export const buildShareUrl = (state, baseUrl) => {
  const url = new URL(baseUrl);
  const params = new URLSearchParams();
  params.set('cluster', state.cluster);
  params.set('partition', state.partition);
  params.set('type', state.jobType);
  params.set('cores', String(state.cores));
  params.set('mem', String(state.memory));
  params.set('gpus', String(state.gpus));
  if (state.gpuType) params.set('gpuType', state.gpuType);
  params.set('time', formatSlurmTime(Math.round(state.totalMinutes * 60)));
  if (state.jobType === 'array') params.set('array', String(state.arrayJobCount));
  url.search = params.toString();
  url.hash = '';
  return url.toString();
};

/**
 * Parse share-link query params into a complete form state, or null when the
 * query is not a valid share link. Unknown or invalid individual params never
 * throw; they fall back to the partition defaults.
 */
export const parseShareParams = (search, clusterConfig) => {
  const params = new URLSearchParams(search || '');

  const cluster = params.get('cluster');
  if (!cluster || !hasOwn(clusterConfig, cluster)) return null;
  const partitions = clusterConfig[cluster].partitions;
  const partition = params.get('partition');
  if (!partition || !hasOwn(partitions, partition)) return null;
  const partitionData = partitions[partition];

  const requestedType = params.get('type');
  const jobType = JOB_TYPES.includes(requestedType) ? requestedType : 'standard';

  const requestedGpuType = params.get('gpuType');
  const gpuTypes = partitionData.gpuTypes;
  const gpuType =
    gpuTypes && requestedGpuType && hasOwn(gpuTypes, requestedGpuType)
      ? requestedGpuType
      : partitionData.defaultGpuType || '';

  const limits = (gpuType && gpuTypes?.[gpuType]) || partitionData;
  // Standard jobs are single-core in the App, so ignore any cores param for them.
  const cores =
    jobType === 'standard'
      ? 1
      : Math.min(parseStrictPositiveInteger(params.get('cores')) ?? partitionData.defaultCores, limits.maxCores);
  const memory = Math.min(
    parseStrictPositiveInteger(params.get('mem')) ?? Math.round(cores * partitionData.defaultMemoryPerCore),
    limits.maxMemory
  );

  let gpus = 0;
  if (partitionData.hasGPU) {
    const rawGpus = params.get('gpus');
    gpus = rawGpus !== null && /^\d+$/.test(rawGpus) ? Math.min(parseInt(rawGpus, 10), MAX_GPUS) : 1;
  }

  const parsedSeconds = parseTimeDirectiveToSeconds(params.get('time'));
  const totalSeconds = Number.isSafeInteger(parsedSeconds) ? parsedSeconds : DEFAULT_RUNTIME_SECONDS;

  const arrayCount = parseStrictPositiveInteger(params.get('array'));

  return {
    cluster,
    partition,
    jobType,
    cores,
    memory,
    gpus,
    gpuType,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
    arrayJobCount: jobType === 'array' && arrayCount ? arrayCount : 1
  };
};
