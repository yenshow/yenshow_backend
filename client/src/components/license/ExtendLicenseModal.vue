<template>
  <div
    v-if="open"
    class="fixed inset-0 z-50 flex items-center justify-center bg-black/70"
  >
    <div
      role="dialog"
      aria-modal="true"
      aria-label="追加授權"
      :class="[
        cardClass,
        'relative flex w-full max-w-3xl max-h-[92dvh] flex-col overflow-hidden rounded-xl shadow-xl mx-3',
      ]"
      @click.stop
    >
      <button
        type="button"
        @click="handleClose"
        class="absolute top-4 right-4 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300"
        title="關閉"
        aria-label="關閉"
      >
        <svg
          class="w-6 h-6"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M6 18L18 6M6 6l12 12"
          />
        </svg>
      </button>

      <h2
        class="shrink-0 px-12 py-4 text-center text-lg font-bold theme-text sm:text-xl"
      >
        追加授權（申請副授權）
      </h2>
      <div class="grid min-h-0 grid-cols-1 gap-4 overflow-y-auto px-5 pb-5 sm:px-6 md:grid-cols-2">
        <div class="md:col-span-2">
          <label class="block theme-text mb-2">目前已有的功能</label>
          <div class="flex flex-wrap gap-1">
            <span
              v-for="feat in orderedExistingFeatures"
              :key="feat"
              class="px-1.5 py-0.5 rounded"
              :class="
                conditionalClass(
                  'bg-indigo-500/20 text-indigo-300',
                  'bg-indigo-100 text-indigo-900',
                )
              "
            >
              {{ getFeatureLabel(feat) }}
            </span>
          </div>
        </div>

        <div>
          <label class="block theme-text mb-2">訂單編號 *</label>
          <input
            v-model="extendOrderNumber"
            type="text"
            placeholder="請輸入訂單編號"
            class="w-full px-4 py-2 rounded-lg border"
            :class="
              conditionalClass(
                'bg-[#2A3441] border-gray-600 theme-text',
                'bg-white border-slate-300',
              )
            "
          />
        </div>

        <LicenseQuotaFields
          v-model="extendQuotas"
          v-model:selected-features="extendFeatures"
          :features="availableExtendFeatures"
          :existing-features="existingFeatures"
          :deployment-profile="target?.deploymentProfile || 'central'"
          :conditional-class="conditionalClass"
          is-extension
          class="md:col-span-2"
        />

        <div class="md:col-span-2">
          <label class="block theme-text mb-3">
            已簽核報價單{{ attachmentRequired ? ' *（圖片或 PDF）' : '（選填，圖片或 PDF）' }}
          </label>
          <div
            class="mt-1 flex justify-center px-6 pt-5 pb-6 border-2 border-dashed rounded-[10px] cursor-pointer hover:border-purple-400"
            :class="conditionalClass('border-gray-600', 'border-gray-300')"
            role="button"
            tabindex="0"
            aria-label="上傳已簽核報價單，支援圖片或 PDF"
            @click="attachmentInputRef?.click()"
            @keydown.enter.prevent="attachmentInputRef?.click()"
            @keydown.space.prevent="attachmentInputRef?.click()"
          >
            <div class="space-y-1 text-center">
              <svg
                class="mx-auto h-12 w-12"
                :class="conditionalClass('text-gray-500', 'text-gray-400')"
                stroke="currentColor"
                fill="none"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  stroke-width="1.5"
                  d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z"
                />
              </svg>
              <p class="pl-1 theme-text">點擊上傳圖片或 PDF</p>
            </div>
            <input
              ref="attachmentInputRef"
              type="file"
              accept="image/*,application/pdf,.pdf"
              class="hidden"
              aria-label="選擇已簽核報價單（圖片或 PDF）"
              @change="handleLicenseAttachmentChange"
            />
          </div>
          <div v-if="attachmentFile" class="mt-4 max-w-md">
            <div class="relative group">
              <img
                v-if="attachmentPreviewIsImage"
                :src="attachmentPreviewUrl"
                alt="已簽核報價單預覽"
                class="w-full max-h-72 object-contain rounded-md border"
                :class="
                  conditionalClass('border-gray-600 bg-[#1f2732]', 'border-slate-300 bg-slate-50')
                "
              />
              <div
                v-else
                class="flex items-center gap-3 px-4 py-3 rounded-md border"
                :class="
                  conditionalClass('border-gray-600 bg-[#1f2732]', 'border-slate-300 bg-slate-50')
                "
              >
                <svg
                  class="h-10 w-10 shrink-0 text-red-500"
                  fill="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path
                    d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8l-6-6zm-1 2l5 5h-5V4zM8 12h8v2H8v-2zm0 4h5v2H8v-2z"
                  />
                </svg>
                <p class="theme-text text-sm break-all">{{ attachmentFile.name }}</p>
              </div>
              <button
                type="button"
                class="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 opacity-75 group-hover:opacity-100 cursor-pointer"
                title="移除附檔"
                aria-label="移除附檔"
                @click.stop="clearLicenseAttachmentSelection"
              >
                &#x2715;
              </button>
            </div>
          </div>
        </div>

        <div class="md:col-span-2">
          <label class="block theme-text mb-2">備註</label>
          <textarea
            v-model="extendNotes"
            rows="2"
            placeholder="選填"
            class="w-full px-4 py-2 rounded-lg border"
            :class="
              conditionalClass(
                'bg-[#2A3441] border-gray-600 theme-text',
                'bg-white border-slate-300',
              )
            "
          ></textarea>
        </div>
      </div>

      <div
        class="flex shrink-0 flex-wrap gap-2 border-t px-5 py-3 sm:px-6"
        :class="conditionalClass('border-gray-600', 'border-slate-200')"
      >
        <p
          v-if="attemptedQuotaSubmit && quotaResult.error"
          role="alert"
          class="w-full text-sm"
          :class="conditionalClass('text-rose-300', 'text-rose-700')"
        >
          {{ quotaResult.error }}
        </p>
        <button
          @click="handleSubmit"
          :disabled="
            submitting ||
            !hasSelection ||
            !extendOrderNumber.trim() ||
            (attachmentRequired && !attachmentFile)
          "
          class="flex-1 bg-purple-500 hover:bg-purple-600 text-white px-4 py-2 rounded-lg transition disabled:opacity-50"
        >
          <span
            v-if="submitting"
            class="animate-spin h-4 w-4 border-b-2 border-white rounded-full inline-block mr-2"
          ></span>
          送出申請
        </button>
        <button
          @click="handleClose"
          class="flex-1 bg-gray-500 hover:bg-gray-600 text-white px-4 py-2 rounded-lg transition"
        >
          取消
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { buildLicenseQuotasPayload, hasLicenseSelection, syncQuotaDraftWithFeatures } from '@/enums/licenseQuota'
import LicenseQuotaFields from '@/components/license/LicenseQuotaFields.vue'
import { isLicenseAttachmentFile } from '@/utils/licenseAttachment.js'

const props = defineProps({
  open: { type: Boolean, default: false },
  submitting: { type: Boolean, default: false },
  attachmentRequired: { type: Boolean, default: true },
  cardClass: { type: String, required: true },
  conditionalClass: { type: Function, required: true },
  target: { type: Object, default: null },
  baFeatures: { type: Array, required: true },
  existingFeatures: { type: Array, default: () => [] },
  getAllowedFeatureKeysByProfile: { type: Function, required: true },
  getFeatureLabel: { type: Function, required: true },
})

const emit = defineEmits(['close', 'submit'])

const extendFeatures = ref([])
const extendNotes = ref('')
const extendQuotas = ref({})
const hasSelection = computed(() =>
  hasLicenseSelection(extendFeatures.value, extendQuotas.value, { isExtension: true }),
)
const attemptedQuotaSubmit = ref(false)
const quotaResult = computed(() =>
  buildLicenseQuotasPayload({
    featureKeys: extendFeatures.value,
    quotaDraft: extendQuotas.value,
    isExtension: true,
    getFeatureLabel: props.getFeatureLabel,
    deploymentProfile: props.target?.deploymentProfile || 'central',
  }),
)
const extendOrderNumber = ref('')
const attachmentInputRef = ref(null)
const attachmentFile = ref(null)
const attachmentPreviewUrl = ref('')

const attachmentPreviewIsImage = computed(() => attachmentFile.value?.type?.startsWith('image/'))

const clearLicenseAttachmentSelection = () => {
  if (attachmentPreviewUrl.value) {
    URL.revokeObjectURL(attachmentPreviewUrl.value)
  }
  attachmentPreviewUrl.value = ''
  attachmentFile.value = null
  if (attachmentInputRef.value) {
    attachmentInputRef.value.value = ''
  }
}

watch(
  () => props.open,
  (isOpen) => {
    clearLicenseAttachmentSelection()
    if (!isOpen) return
    extendFeatures.value = []
    extendNotes.value = ''
    extendQuotas.value = {}
    attemptedQuotaSubmit.value = false
    extendOrderNumber.value = ''
  },
)

const availableExtendFeatures = computed(() => {
  const profile = props.target?.deploymentProfile || 'central'
  const allowed = props.getAllowedFeatureKeysByProfile(profile)
  return (props.baFeatures || []).filter((f) => allowed.includes(f.value))
})

const featureOrderIndex = computed(() => {
  const map = new Map()
  for (const [idx, feat] of (props.baFeatures || []).entries()) {
    if (!feat?.value) continue
    map.set(feat.value, idx)
  }
  return map
})

const orderFeatureKeys = (featureKeys) => {
  const safe = Array.isArray(featureKeys) ? featureKeys : []
  const order = featureOrderIndex.value
  return [...safe].sort((a, b) => {
    const aIdx = order.has(a) ? order.get(a) : Number.MAX_SAFE_INTEGER
    const bIdx = order.has(b) ? order.get(b) : Number.MAX_SAFE_INTEGER
    if (aIdx !== bIdx) return aIdx - bIdx
    return String(a).localeCompare(String(b))
  })
}

const orderedExistingFeatures = computed(() => orderFeatureKeys(props.existingFeatures))

watch(
  () => extendFeatures.value,
  (features) =>
    syncQuotaDraftWithFeatures(
      extendQuotas.value,
      features,
      props.target?.deploymentProfile || 'central',
    ),
)

const handleLicenseAttachmentChange = (event) => {
  const input = event.target
  const file = input?.files?.[0]
  if (!file || !isLicenseAttachmentFile(file)) {
    if (input) input.value = ''
    return
  }
  if (attachmentPreviewUrl.value) {
    URL.revokeObjectURL(attachmentPreviewUrl.value)
  }
  attachmentFile.value = file
  attachmentPreviewUrl.value = file.type.startsWith('image/') ? URL.createObjectURL(file) : ''
}

const handleSubmit = () => {
  if (!props.target) return
  if (!hasSelection.value) return
  const orderNo = extendOrderNumber.value.trim()
  if (!orderNo) return
  const file = attachmentFile.value
  if ((props.attachmentRequired || file) && !isLicenseAttachmentFile(file)) {
    emit('submit', { error: '請上傳已簽核報價單（圖片或 PDF）' })
    return
  }

  attemptedQuotaSubmit.value = true
  if (quotaResult.value.error) return

  emit('submit', {
    features: extendFeatures.value,
    orderNumber: orderNo,
    notes: extendNotes.value || null,
    quotas: quotaResult.value.quotas,
    imageFile: file,
  })
}

const handleClose = () => {
  emit('close')
}
</script>
