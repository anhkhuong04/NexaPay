import { useState, useRef } from "react";
import {
  Button,
  Dialog,
  DialogTrigger,
  DialogSurface,
  DialogBody,
  DialogTitle,
  DialogContent,
  DialogActions,
  Field,
  Input,
} from "@fluentui/react-components";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiError, errorMessage } from "./api";
import { consoleApi, type ConsoleWallet } from "./console";
import { Notice } from "./components";
export function WalletStatusAction({
  actor,
  userId,
  wallet,
}: {
  actor: string;
  userId: string;
  wallet: ConsoleWallet;
}) {
  const client = useQueryClient();
  const trigger = useRef<HTMLButtonElement>(null);
  const [review, setReview] = useState<ConsoleWallet | null>(null);
  const [reason, setReason] = useState("");
  const change = useMutation({
    mutationFn: ({ snapshot, why }: { snapshot: ConsoleWallet; why: string }) =>
      consoleApi.change(
        snapshot.id,
        snapshot.status,
        snapshot.status === "ACTIVE" ? "LOCKED" : "ACTIVE",
        why,
      ),
    onSuccess: () => {
      setReview(null);
      setReason("");
      void client.invalidateQueries({ queryKey: ["console", actor] });
    },
    onError: () => {
      void client.invalidateQueries({
        queryKey: ["console", actor, "user", userId],
      });
    },
  });
  const stale = change.error instanceof ApiError && change.error.status === 409;
  return (
    <Dialog
      surfaceMotion={{
        onMotionFinish: (_, data) => {
          if (data.direction === "exit" && !review) trigger.current?.focus();
        },
      }}
      open={!!review}
      onOpenChange={(_, data) => {
        if (change.isPending) return;
        if (data.open) {
          change.reset();
          setReason("");
          setReview({ ...wallet });
        } else setReview(null);
      }}
    >
      <DialogTrigger disableButtonEnhancement>
        <Button ref={trigger}>
          {wallet.status === "ACTIVE" ? "Khóa ví" : "Mở khóa ví"}
        </Button>
      </DialogTrigger>
      <DialogSurface>
        <DialogBody>
          <DialogTitle>
            {review?.status === "ACTIVE"
              ? "Xác nhận khóa ví"
              : "Xác nhận mở khóa ví"}
          </DialogTitle>
          <DialogContent>
            <p>
              Mã ví: <code>{review?.id}</code>
            </p>
            <p>
              Trạng thái hiện tại: {review?.status}. Khóa ví chặn giao dịch mới
              theo chính sách; lịch sử vẫn truy cập được.
            </p>
            <Field label="Lý do" required>
              <Input
                autoFocus
                value={reason}
                onChange={(_, data) => setReason(data.value)}
                maxLength={1000}
              />
            </Field>
            {change.isError && (
              <Notice error>
                {errorMessage(change.error)}
                {stale &&
                  " Đóng và mở lại xác nhận sau khi tải trạng thái mới."}
              </Notice>
            )}
          </DialogContent>
          <DialogActions>
            <DialogTrigger action="close" disableButtonEnhancement>
              <Button disabled={change.isPending}>Hủy</Button>
            </DialogTrigger>
            <Button
              appearance="primary"
              disabled={!reason.trim() || change.isPending || stale}
              onClick={() =>
                review && change.mutate({ snapshot: review, why: reason })
              }
            >
              {change.isPending ? "Đang xử lý…" : "Xác nhận"}
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}
