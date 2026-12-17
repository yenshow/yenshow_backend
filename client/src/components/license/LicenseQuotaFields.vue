<template>
  <div class="space-y-5 theme-text">
    <div
      v-if="poolSystems.length"
      class="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 rounded-lg border px-4 py-3"
      :class="conditionalClass('border-sky-700/70 bg-sky-950/35', 'border-sky-200 bg-sky-50')"
    >
      <div class="min-w-0 flex-1 basis-48">
        <label :for="poolId + '-amount'" class="text-sm font-semibold">
          {{ poolTitle }}{{ poolRequired ? ' *' : '' }}
        </label>
        <p :id="poolId + '-scope'" class="mt-1 text-xs leading-relaxed opacity-75">
          {{
            poolRequired
              ? '已選電梯，需填共用點數。'
              : '填入後開放此方案的所有點數功能。純設備授權可留空。'
          }}
        </p>
      </div>
      <div class="flex items-center gap-2 text-sm">
        <input
          :id="poolId + '-amount'"
          v-model="maxPoints"
          type="number"
          min="0"
          step="1"
          inputmode="numeric"
          :required="poolRequired"
          :aria-describedby="poolId + '-scope'"
          class="w-24 rounded-lg border px-3 py-1.5 text-right"
          :class="inputClass"
        />
        <span>點</span>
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

    <fieldset v-if="deviceFeatures.length" class="min-w-0">
      <legend class="mb-2 font-semibold">
        {{ isExtension ? '設備模組與追加台數' : '設備模組與台數' }}
      </legend>
      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div
          v-for="feature in deviceFeatures"
          :key="feature.value"
          class="flex min-h-12 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border px-3 py-2 text-sm"
          :class="featureClass(feature.value)"
        >
          <label class="flex flex-1 cursor-pointer items-center gap-2 self-stretch">
            <input
              v-model="selectedFeatures"
              type="checkbox"
              :value="feature.value"
              class="accent-sky-500"
            />
            <span>
              {{ feature.label }}
              <small v-if="existingFeatures.includes(feature.value)" class="ml-1 opacity-70"
                >已授權</small
              >
            </span>
          </label>
          <label v-if="quotaDraft[feature.value]" class="inline-flex items-center gap-1">
            <input
              v-model="quotaDraft[feature.value].maxDevices"
              type="number"
              min="0"
              step="1"
              inputmode="numeric"
              placeholder="不限"
              :aria-label="feature.label + (isExtension ? '追加台數' : '台數')"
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
  POINTS_POOL_KEY,
  hasPointsPoolConsumer,
  isPointsPoolMember,
  usesPointsPool,
} from '@/enums/baLicenseFeatures'

const props = defineProps({
  features: { type: Array, required: true },
  existingFeatures: { type: Array, default: () => [] },
  conditionalClass: { type: Function, required: true },
  isExtension: { type: Boolean, default: false },
})

const selectedFeatures = defineModel('selectedFeatures', { type: Array, required: true })
const quotaDraft = defineModel({ type: Object, required: true })

const poolSystems = computed(() =>
  props.features
    .filter(
      ({ value }) =>
        usesPointsPool(value) && (value !== 'elevator' || selectedFeatures.value.includes(value)),
    )
    .map(({ value, label }) => (value === 'elevator' ? '電梯樓層偵測' : label)),
)
const poolRequired = computed(() => hasPointsPoolConsumer(selectedFeatures.value))
const maxPoints = computed({
  get: () => quotaDraft.value[POINTS_POOL_KEY]?.maxPoints ?? '',
  set: (maxPoints) => {
    quotaDraft.value[POINTS_POOL_KEY] = { maxPoints }
  },
})
const deviceFeatures = computed(() =>
  props.features.filter(({ value }) => !isPointsPoolMember(value)),
)
const poolId = useId()
const poolTitle = computed(() => (props.isExtension ? '追加共用點數' : '共用點數上限'))

const featureClass = (value) =>
  selectedFeatures.value.includes(value)
    ? props.conditionalClass('border-sky-600 bg-sky-950/35', 'border-sky-400 bg-sky-50')
    : props.conditionalClass('border-gray-600 bg-[#2A3441]', 'border-slate-300 bg-white')

const inputClass = computed(() =>
  props.conditionalClass('border-gray-600 bg-[#1f2732]', 'border-slate-300 bg-white'),
)
</script>
