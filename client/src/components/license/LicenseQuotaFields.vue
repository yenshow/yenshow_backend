<template>
  <div class="space-y-5 theme-text">
    <div
      v-if="poolSystems.length"
      class="space-y-3 rounded-lg border px-4 py-3"
      :class="conditionalClass('border-sky-700/70 bg-sky-950/35', 'border-sky-200 bg-sky-50')"
    >
      <div class="min-w-0">
        <p class="text-sm font-semibold">{{ poolTitle }}</p>
        <p :id="poolId + '-scope'" class="mt-1 text-xs leading-relaxed opacity-75">
          {{
            isExtension
              ? '可只填 DI 或 DO 點數（空白＝不限，0＝該池不允許任何點）；各授權點數將逐池加總。'
              : '填入後開放此方案的所有點數功能；空白＝不限，0＝該池不允許任何點。純設備授權可留空。'
          }}
        </p>
      </div>

      <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div
          v-for="pool in POINTS_POOL_FIELDS"
          :key="pool.key"
          class="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm"
          :class="poolItemClass"
        >
          <div class="min-w-0">
            <label :for="`${poolId}-${pool.key}`" class="block font-medium">
              {{ isExtension ? `追加 ${pool.label}` : pool.label }}
            </label>
            <p class="text-[11px] opacity-70">{{ pool.hint }}</p>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            <input
              :id="`${poolId}-${pool.key}`"
              v-model="poolModels[pool.key].value"
              type="number"
              min="0"
              step="1"
              inputmode="numeric"
              placeholder="不限"
              :aria-describedby="poolId + '-scope'"
              class="w-24 rounded-lg border px-3 py-1.5 text-right"
              :class="inputClass"
            />
            <span>點</span>
          </div>
        </div>
      </div>

      <div
        class="w-full border-t pt-3"
        :class="conditionalClass('border-sky-700/50', 'border-sky-200')"
      >
        <p :id="poolId + '-systems-label'" class="mb-2 text-xs font-semibold">適用系統</p>
        <ul
          :id="poolId + '-systems'"
          :aria-labelledby="poolId + '-systems-label'"
          role="list"
          class="flex list-none flex-wrap gap-1.5"
        >
          <li
            v-for="system in poolSystems"
            :key="system"
            class="rounded-md px-2.5 py-1 text-xs leading-4"
            :class="conditionalClass('bg-white/10 text-slate-100', 'bg-slate-200/80 text-slate-800')"
          >
            {{ system }}
          </li>
        </ul>
      </div>
    </div>

    <fieldset v-if="formRows.length" class="min-w-0">
      <legend class="mb-2 font-semibold">
        {{ isExtension ? '追加功能模組與台數' : '功能模組與台數' }}
      </legend>
      <p class="mb-2 text-xs leading-relaxed opacity-75">
        {{
          isExtension
            ? '勾選要追加的功能，並在同一列填寫台數或席次（空白＝不追加該項，0＝不允許）；各授權台數將逐鍵加總。'
            : '勾選功能後，可在同一列直接填寫台數或席次。空白＝不限，0＝不允許。'
        }}
      </p>
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div
          v-for="row in formRows"
          :key="row.key"
          class="flex min-h-12 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-sm"
          :class="[rowClass(row), row.hardware.length > 1 ? 'sm:col-span-2' : '']"
        >
          <label
            v-if="row.feature"
            class="flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch"
          >
            <input
              v-model="selectedFeatures"
              type="checkbox"
              :value="row.feature.value"
              class="accent-sky-500"
            />
            <span>
              {{ row.feature.label }}
              <small v-if="existingFeatures.includes(row.feature.value)" class="ml-1 opacity-70"
                >已授權</small
              >
            </span>
          </label>
          <span v-else class="min-w-0 font-medium">{{ row.hardwareLabel }}</span>

          <label
            v-if="row.feature && isSeatFeature(row.feature.value) && quotaDraft[row.feature.value]"
            class="inline-flex items-center gap-1"
          >
            <input
              v-model="quotaDraft[row.feature.value].maxDevices"
              type="number"
              min="0"
              step="1"
              inputmode="numeric"
              placeholder="不限"
              :aria-label="row.feature.label + (isExtension ? '追加席次' : '席次')"
              class="w-16 rounded border px-2 py-1 text-right"
              :class="inputClass"
            />
            <span class="text-xs opacity-75">席</span>
          </label>

          <label
            v-for="hardware in row.hardware"
            :key="hardware.key"
            class="flex shrink-0 items-center gap-1"
          >
            <span v-if="row.hardware.length > 1" class="text-xs opacity-75">
              {{ hardware.label }}
            </span>
            <input
              :id="`${poolId}-${hardware.key}`"
              v-model="hardwareModels[hardware.key].value"
              type="number"
              min="0"
              step="1"
              inputmode="numeric"
              placeholder="不限"
              :aria-label="hardware.label + (isExtension ? '追加台數' : '台數')"
              class="w-16 rounded border px-2 py-1 text-right"
              :class="inputClass"
            />
            <span class="text-xs opacity-75">台</span>
          </label>
        </div>
      </div>
    </fieldset>
  </div>
</template>

<script setup>
import { computed, useId } from 'vue'
import {
  HARDWARE_QUOTA_FIELDS,
  POINTS_POOL_FIELDS,
  getAllowedHardwareKeysByProfile,
  getFeatureHardwareKeys,
  isPointsPoolMember,
  isSeatFeature,
  usesPointsPool,
} from '@/enums/baLicenseFeatures'

const props = defineProps({
  features: { type: Array, required: true },
  existingFeatures: { type: Array, default: () => [] },
  conditionalClass: { type: Function, required: true },
  isExtension: { type: Boolean, default: false },
  deploymentProfile: { type: String, default: 'central' },
})

const selectedFeatures = defineModel('selectedFeatures', { type: Array, required: true })
const quotaDraft = defineModel({ type: Object, required: true })

const poolSystems = computed(() =>
  props.features
    .filter(
      ({ value }) =>
        usesPointsPool(value) && (value !== 'elevator' || selectedFeatures.value.includes(value)),
    )
    .map(({ value, label }) => (value === 'elevator' ? '電梯樓層偵測（DI）' : label)),
)

const poolModels = Object.fromEntries(
  POINTS_POOL_FIELDS.map(({ key }) => [
    key,
    computed({
      get: () => quotaDraft.value[key]?.maxPoints ?? '',
      set: (maxPoints) => {
        quotaDraft.value[key] = { maxPoints }
      },
    }),
  ]),
)

const hardwareModels = Object.fromEntries(
  HARDWARE_QUOTA_FIELDS.map(({ key }) => [
    key,
    computed({
      get: () => quotaDraft.value[key]?.maxDevices ?? '',
      set: (maxDevices) => {
        quotaDraft.value[key] = { maxDevices }
      },
    }),
  ]),
)

const switchFeatures = computed(() =>
  props.features.filter(({ value }) => !isPointsPoolMember(value)),
)

const hardwareByKey = computed(() => {
  const allowed = new Set(getAllowedHardwareKeysByProfile(props.deploymentProfile))
  return Object.fromEntries(
    HARDWARE_QUOTA_FIELDS.filter(({ key }) => allowed.has(key)).map((hardware) => [
      hardware.key,
      hardware,
    ]),
  )
})

const formRows = computed(() => {
  const attached = new Set()
  const rows = []

  for (const feature of switchFeatures.value) {
    const hardware = getFeatureHardwareKeys(feature.value)
      .map((key) => hardwareByKey.value[key])
      .filter(Boolean)
    hardware.forEach(({ key }) => attached.add(key))
    rows.push({
      key: `feature-${feature.value}`,
      feature,
      hardware,
    })
  }

  for (const hardware of Object.values(hardwareByKey.value)) {
    if (attached.has(hardware.key)) continue
    rows.push({
      key: `hardware-${hardware.key}`,
      hardware: [hardware],
      hardwareLabel: hardware.label,
    })
  }

  return rows
})

const poolId = useId()
const poolTitle = computed(() => (props.isExtension ? '追加 DI／DO 點數池' : 'DI／DO 點數池上限'))

const poolItemClass = computed(() =>
  props.conditionalClass('border-sky-800/60 bg-[#1f2732]/60', 'border-sky-200 bg-white/80'),
)

const rowClass = (row) => {
  if (row.feature && selectedFeatures.value.includes(row.feature.value)) {
    return props.conditionalClass('border-sky-600 bg-sky-950/35', 'border-sky-400 bg-sky-50')
  }
  return props.conditionalClass('border-gray-600 bg-[#2A3441]', 'border-slate-300 bg-white')
}

const inputClass = computed(() =>
  props.conditionalClass('border-gray-600 bg-[#1f2732]', 'border-slate-300 bg-white'),
)
</script>
