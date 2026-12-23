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
const poolSystems = (form) => form.findAll('[id$="-systems"] li').map((item) => item.text())

describe('授權表單的 DI／DO 點數池', () => {
  it('可分別填寫 DI／DO 點數（含 0 點）與電梯台數，留空則不輸出該池', async () => {
    const form = mount(CreateLicenseModal, { props })
    await form.get('input[placeholder="請輸入客戶名稱"]').setValue('測試客戶')
    await form.get('input[placeholder="請輸入訂單編號"]').setValue('MAIN-01')
    expect(poolSystems(form)).not.toContain('電梯樓層偵測（DI）')
    await toggleFeature(form, 'elevator')
    expect(poolSystems(form)).toContain('電梯樓層偵測（DI）')

    await form.get('input[id$="-di_points"]').setValue(400)
    await form.get('input[id$="-do_points"]').setValue(0)
    await form.get('input[aria-label="電梯管理台數"]').setValue(3)
    await submit(form, '建立')
    expect(form.emitted('submit')[0][0].quotas).toEqual({
      elevator: { maxDevices: 3 },
      di_points: { maxPoints: 400 },
      do_points: { maxPoints: 0 },
    })
    form.unmount()
  })

  it('可只填 DI 點數（DO 留空＝不限），切換方案時保留點數並清除不適用的設備', async () => {
    const form = mount(CreateLicenseModal, { props })
    await form.get('input[placeholder="請輸入客戶名稱"]').setValue('測試客戶')
    await form.get('input[placeholder="請輸入訂單編號"]').setValue('MAIN-POINTS')
    expect(poolSystems(form)).toContain('照明系統')
    expect(poolSystems(form)).toContain('環境品質')
    await toggleFeature(form, 'elevator')
    await form.get('input[id$="-di_points"]').setValue(250)

    const constructionBtn = form.findAll('button').find((b) => b.text().includes('YSOS'))
    await constructionBtn.trigger('click')
    expect(poolSystems(form)).toEqual(['環境品質'])

    await submit(form, '建立')
    expect(form.emitted('submit')[0][0].quotas).toEqual({
      di_points: { maxPoints: 250 },
    })
    form.unmount()
  })

  it('副授權可只追加 DO 點數（不勾選設備模組，features 為空陣列）', async () => {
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
