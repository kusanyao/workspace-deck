/** 通用弹窗框架：统一处理遮罩点击 / Esc / Enter 提交 / 错误区 / busy 状态 / 关闭清理 */

export interface ModalHandle {
  overlay: HTMLDivElement;
  modal: HTMLDivElement;
  /** 关闭弹窗（清空 #modal-root 并解绑键盘监听） */
  close: () => void;
  showError: (msg: string) => void;
  clearError: () => void;
  setBusy: (busy: boolean) => void;
  isClosed: () => boolean;
}

export interface ModalOptions {
  /** 标题 HTML（调用方负责转义） */
  titleHtml: string;
  /** 表单主体 HTML（不含错误区与按钮区，由框架统一追加） */
  bodyHtml: string;
  submitText: string;
  busyText: string;
  /** 各弹窗保留自己的 id，便于样式/测试定位 */
  submitId: string;
  cancelId: string;
  errorId: string;
  cancelText?: string;
  /** 回车提交（焦点不在按钮上时）；默认 true */
  submitOnEnter?: boolean;
  /** 打开后聚焦（并全选）的元素选择器 */
  focusSelector?: string;
  /** 提交逻辑：校验失败可调用 handle.showError 并 return；抛出的异常会显示在错误区 */
  onSubmit: (handle: ModalHandle) => Promise<void> | void;
  /** 弹窗关闭时回调（如清理定时器） */
  onClose?: () => void;
}

export function openModal(opts: ModalOptions): ModalHandle {
  const root = document.getElementById("modal-root") as HTMLDivElement;
  root.innerHTML = `
    <div class="modal-overlay">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-title">${opts.titleHtml}</div>
        ${opts.bodyHtml}
        <div class="form-error" id="${opts.errorId}" hidden></div>
        <div class="modal-actions">
          <button type="button" class="btn" id="${opts.cancelId}">${opts.cancelText ?? "取消"}</button>
          <button type="button" class="btn primary" id="${opts.submitId}">${opts.submitText}</button>
        </div>
      </div>
    </div>`;

  const overlay = root.querySelector<HTMLDivElement>(".modal-overlay")!;
  const modal = root.querySelector<HTMLDivElement>(".modal")!;
  const errorEl = root.querySelector<HTMLDivElement>(`#${opts.errorId}`)!;
  const submitBtn = root.querySelector<HTMLButtonElement>(`#${opts.submitId}`)!;
  const cancelBtn = root.querySelector<HTMLButtonElement>(`#${opts.cancelId}`)!;

  let busy = false;
  let closed = false;

  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener("keydown", onKey);
    root.innerHTML = "";
    opts.onClose?.();
  }

  function showError(msg: string) {
    errorEl.textContent = msg;
    errorEl.hidden = false;
  }

  function clearError() {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }

  function setBusy(b: boolean) {
    busy = b;
    submitBtn.disabled = b;
    submitBtn.textContent = b ? opts.busyText : opts.submitText;
  }

  const handle: ModalHandle = {
    overlay,
    modal,
    close,
    showError,
    clearError,
    setBusy,
    isClosed: () => closed,
  };

  async function submit() {
    if (busy || closed) return;
    setBusy(true);
    clearError();
    try {
      await opts.onSubmit(handle);
    } catch (e) {
      if (!closed) showError(String(e));
    } finally {
      if (!closed) setBusy(false);
    }
  }

  function onKey(e: KeyboardEvent) {
    if (closed) return;
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (
      opts.submitOnEnter !== false &&
      e.key === "Enter" &&
      (e.target as HTMLElement).tagName !== "BUTTON"
    ) {
      e.preventDefault();
      void submit();
    }
  }

  cancelBtn.addEventListener("click", close);
  submitBtn.addEventListener("click", () => void submit());
  overlay.addEventListener("mousedown", (e) => {
    if (e.target === overlay) close();
  });
  document.addEventListener("keydown", onKey);

  if (opts.focusSelector) {
    const el = root.querySelector<HTMLElement>(opts.focusSelector);
    if (el) {
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
    }
  }

  return handle;
}
