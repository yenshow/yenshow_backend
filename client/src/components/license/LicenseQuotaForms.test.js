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

describe('授權表單的共用點數', () => {
  it('必填共用點數上限，並將 0 點與電梯台數分別提交', async () => {
    const form = mount(CreateLicenseModal, { props })
    await form.get('input[placeholder="請輸入客戶名稱"]').setValue('測試客戶')
    await form.get('input[placeholder="請輸入訂單編號"]').setValue('MAIN-01')
    expect(poolSystems(form)).not.toContain('電梯樓層偵測')
    await toggleFeature(form, 'elevator')
    expect(poolSystems(form)).toContain('電梯樓層偵測')
    expect(form.text()).toContain('已選電梯，需填共用點數')

    await submit(form, '建立')
    expect(form.get('[role="alert"]').text()).toContain('請輸入共用點數上限')
    expect(form.emitted('submit')).toBeUndefined()

    await form.get('input[id$="-amount"]').setValue(0)
    await form.get('input[aria-label="電梯管理台數"]').setValue(3)
    await submit(form, '建立')
    expect(form.emitted('submit')[0][0].quotas).toEqual({
      elevator: { maxDevices: 3 },
      points_pool: { maxPoints: 0 },
    })
    form.unmount()
  })

  it('可只填共用點數，切換方案時保留點數並清除不適用的設備', async () => {
    const form = mount(CreateLicenseModal, { props })
    await form.get('input[placeholder="請輸入客戶名稱"]').setValue('測試客戶')
    await form.get('input[placeholder="請輸入訂單編號"]').setValue('MAIN-POINTS')
    expect(poolSystems(form)).toContain('照明系統')
    expect(poolSystems(form)).toContain('環境品質')
    await toggleFeature(form, 'elevator')
    await form.get('input[id$="-amount"]').setValue(100)
    await submit(form, 'YSOS 工地管理平台')
    expect(form.find('input[value="elevator"]').exists()).toBe(false)
    expect(form.find('input[value="lighting"]').exists()).toBe(false)
    expect(form.find('input[value="environment"]').exists()).toBe(false)
    expect(poolSystems(form)).toEqual(['環境品質'])
    expect(form.get('input[id$="-amount"]').element.value).toBe('100')
    await submit(form, '建立')
    expect(form.emitted('submit')[0][0]).toMatchObject({
      deploymentProfile: 'construction',
      features: [],
      quotas: { points_pool: { maxPoints: 100 } },
    })
    form.unmount()
  })

  it('副授權可獨立追加共用點數', async () => {
    const form = mount(ExtendLicenseModal, {
      props: { ...props, target: { deploymentProfile: 'central' }, existingFeatures: ['lighting'] },
    })
    await form.get('input[placeholder="請輸入訂單編號"]').setValue('EXT-01')
    expect(form.find('input[value="lighting"]').exists()).toBe(false)
    expect(poolSystems(form)).toContain('照明系統')
    await form.get('input[id$="-amount"]').setValue(25)
    await submit(form, '送出申請')
    expect(form.emitted('submit')[0][0]).toMatchObject({
      features: [],
      quotas: { points_pool: { maxPoints: 25 } },
    })
    form.unmount()
  })

  it('只選影像監控時可單獨提交台數', async () => {
    const form = mount(CreateLicenseModal, { props })
    await form.get('input[placeholder="請輸入客戶名稱"]').setValue('測試客戶')
    await form.get('input[placeholder="請輸入訂單編號"]').setValue('MAIN-02')
    await toggleFeature(form, 'surveillance')
    expect(form.get('input[id$="-amount"]').element.value).toBe('')
    await submit(form, '建立')
    expect(form.emitted('submit')[0][0].quotas).toEqual({ surveillance: { maxDevices: 4 } })
    form.unmount()
  })
})
