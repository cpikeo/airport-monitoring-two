import { onBeforeUnmount, onMounted, type Ref } from 'vue'

export function useAnchoredPopover(
  anchor: Ref<HTMLElement | undefined>, popup: Ref<HTMLElement | undefined>, minimumWidth: number,
  { preferredHeight = 216, maximumHeight = 320 } = {},
) {
  function place() {
    if (!anchor.value || !popup.value) return
    const rect = anchor.value.getBoundingClientRect()
    const { clientWidth, clientHeight } = document.documentElement
    const inset = 8
    const gap = 4
    const width = Math.min(Math.max(minimumWidth, rect.width), clientWidth - inset * 2)
    const below = clientHeight - rect.bottom - gap - inset
    const above = rect.top - gap - inset
    const placeAbove = below < preferredHeight && above > below
    Object.assign(popup.value.style, {
      left: Math.max(inset, Math.min(rect.left, clientWidth - width - inset)) + 'px',
      width: width + 'px',
      maxHeight: Math.max(0, Math.min(maximumHeight, placeAbove ? above : below)) + 'px',
      top: placeAbove ? 'auto' : rect.bottom + gap + 'px',
      bottom: placeAbove ? clientHeight - rect.top + gap + 'px' : 'auto',
    })
  }

  function reposition(event: Event) {
    if (event.target instanceof Node && popup.value?.contains(event.target)) return
    if (popup.value?.matches(':popover-open')) place()
  }
  onMounted(() => {
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('resize', reposition)
    window.removeEventListener('scroll', reposition, true)
  })
  return place
}
