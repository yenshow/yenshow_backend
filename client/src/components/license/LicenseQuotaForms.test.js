import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import CreateLicenseModal from './CreateLicenseModal.vue'
import ExtendLicenseModal from './ExtendLicenseModal.vue'
import {
  BA_FEATURES,
  getAllowedFeatureKeysByProfile,
  getFeatureLabel,
} from '@/enums/baLicenseFeatures'

const props = {
  open: true,
  attachmentRequired: false,
  cardClass: '',
  conditionalClass: (_dark, light) => light,
  baFeatures: BA_FEATURES,
  getAllowedFeatureKeysByProfile,
  getFeatureLabel,
}

const submit = (form, label) =>
  form
    .findAll('button')
    .find((button) => button.text() === label)
    .trigger('click')
const toggleFeature = (form, feature, checked = true) =>
  form.get(`input[type="checkbox"][value="${feature}"]`).setValue(checked)
const fillMainLicense = async (form, orderNumber) => {
  await form.get('input[placeholder="請輸入客戶名稱"]').setValue('測試客戶')
  await form.get('input[placeholder="請輸入訂單編號"]').setValue(orderNumber)
}

describe('授權表單的基本數量與 DI／DO 點數池', () => {
  it('新增主 LK 預填 YSOP 基本數量，且不提供時段簽到', async () => {
    const form = mount(CreateLicenseModal, { props })
    await fillMainLicense(form, 'MAIN-YSOP')
    expect(form.find('input[type="checkbox"][value="roll_call"]').exists()).toBe(false)

    await submit(form, '建立')
    const payload = form.emitted('submit')[0][0]
    expect(payload.features).toEqual([
      'people_counting',
      'vehicle_access',
      'surveillance',
      'elevator',
      'intercom',
      'fire_warning',
      'multimedia',
    ])
    expect(payload.quotas).toEqual({
      di_points: { maxPoints: 16 },
      do_points: { maxPoints: 2 },
      people_counting: { maxDevices: 2 },
      vehicle_access: { maxDevices: 2 },
      surveillance: { maxDevices: 2 },
      elevator: { maxDevices: 2 },
      intercom: { maxDevices: 1 },
      fire_warning: { maxDevices: 1 },
      multimedia: { maxDevices: 1 },
    })
    form.unmount()
  })

  it('預填值可修改或取消勾選，DO 留空則不輸出該池', async () => {
    const form = mount(CreateLicenseModal, { props })
    await fillMainLicense(form, 'MAIN-EDIT')
    for (const feature of ['people_counting', 'vehicle_access', 'surveillance', 'intercom', 'fire_warning', 'multimedia']) {
      await toggleFeature(form, feature, false)
    }
    await form.get('input[aria-label="電梯管理台數"]').setValue(3)
    await form.get('input[id$="-di_points"]').setValue(400)
    await form.get('input[id$="-do_points"]').setValue('')

    await submit(form, '建立')
    expect(form.emitted('submit')[0][0].quotas).toEqual({
      elevator: { maxDevices: 3 },
      di_points: { maxPoints: 400 },
    })
    form.unmount()
  })

  it('切換為 YSOS 時改預填 YSOS 基本數量（DI 2 點、DO 0 點）', async () => {
    const form = mount(CreateLicenseModal, { props })
    await fillMainLicense(form, 'MAIN-YSOS')
    const constructionBtn = form.findAll('button').find((b) => b.text().includes('YSOS'))
    await constructionBtn.trigger('click')

    await submit(form, '建立')
    const payload = form.emitted('submit')[0][0]
    expect(payload.deploymentProfile).toBe('construction')
    expect(payload.features).toEqual(['people_counting', 'roll_call', 'vehicle_access', 'surveillance'])
    expect(payload.quotas).toEqual({
      di_points: { maxPoints: 2 },
      do_points: { maxPoints: 0 },
      people_counting: { maxDevices: 2 },
      roll_call: { maxDevices: 2 },
      vehicle_access: { maxDevices: 2 },
      surveillance: { maxDevices: 2 },
    })
    form.unmount()
  })

  it('副授權不預填，可只追加 DO 點數（features 為空陣列）', async () => {
    const form = mount(ExtendLicenseModal, {
      props: {
        ...props,
        target: {
          id: 'main-1',
          customerName: '測試客戶',
          deploymentProfile: 'central',
          features: ['surveillance'],
          quotas: { surveillance: { maxDevices: 4 } },
        },
        existingFeatures: ['surveillance'],
      },
    })
    expect(form.get('input[id$="-di_points"]').element.value).toBe('')
    await form.get('input[placeholder="請輸入訂單編號"]').setValue('EXT-DO-01')
    await form.get('input[id$="-do_points"]').setValue(50)
    await submit(form, '送出申請')
    expect(form.emitted('submit')[0][0].features).toEqual([])
    expect(form.emitted('submit')[0][0].quotas).toEqual({
      do_points: { maxPoints: 50 },
    })
    form.unmount()
  })
})
