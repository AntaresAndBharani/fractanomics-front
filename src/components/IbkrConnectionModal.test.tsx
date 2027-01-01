import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { IbkrConnectionModal } from "./IbkrConnectionModal";
import type { IbkrConnectionStatus } from "../types/ibkr";

const BASE_STATUS: IbkrConnectionStatus = {
  connected: false,
  has_snapshot: false,
  encryption_configured: true,
  token_hint: null,
  query_id: null,
  token_expires_at: null,
  token_expiring_soon: false,
  token_expired: false,
  last_synced_at: null,
  last_sync_source: null,
  last_sync_error: null,
  last_sync_error_code: null,
  account_ids: [],
};

describe("IbkrConnectionModal", () => {
  it("validates Query ID and submits Flex connection", async () => {
    const onSave = vi.fn(async () => ({ ok: true }));
    const onClose = vi.fn();
    render(
      <IbkrConnectionModal
        open={true}
        status={BASE_STATUS}
        syncing={false}
        onClose={onClose}
        onSaveConnection={onSave}
        onDisconnect={vi.fn(async () => ({ ok: true }))}
        onUploadXml={vi.fn(async () => ({ ok: true }))}
      />
    );

    fireEvent.change(screen.getByPlaceholderText("Paste IBKR Flex Token"), {
      target: { value: "VALID-TOKEN-9999" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. 1048291"), {
      target: { value: "abc" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Test & Connect/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(/digits only/i);

    fireEvent.change(screen.getByPlaceholderText("e.g. 1048291"), {
      target: { value: "1048291" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Test & Connect/i }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      flex_token: "VALID-TOKEN-9999",
      query_id: "1048291",
      token_expires_at: null,
      test_sync: true,
    });
  });

  it("shows encryption-not-configured guidance and allows switching to XML upload tab", () => {
    render(
      <IbkrConnectionModal
        open={true}
        status={{ ...BASE_STATUS, encryption_configured: false }}
        syncing={false}
        onClose={vi.fn()}
        onSaveConnection={vi.fn(async () => ({ ok: true }))}
        onDisconnect={vi.fn(async () => ({ ok: true }))}
        onUploadXml={vi.fn(async () => ({ ok: true }))}
      />
    );

    expect(screen.getByText(/IBKR_ENCRYPTION_KEY/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Test & Connect/i })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Upload Flex XML/i }));
    expect(screen.getByText(/Drop IBKR Activity Flex XML here/i)).toBeInTheDocument();
  });

  it("requires confirmation before disconnecting", async () => {
    const onDisconnect = vi.fn(async () => ({ ok: true }));
    render(
      <IbkrConnectionModal
        open={true}
        status={{
          ...BASE_STATUS,
          connected: true,
          token_hint: "••••9999",
          query_id: "1048291",
        }}
        syncing={false}
        onClose={vi.fn()}
        onSaveConnection={vi.fn(async () => ({ ok: true }))}
        onDisconnect={onDisconnect}
        onUploadXml={vi.fn(async () => ({ ok: true }))}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /^Disconnect$/i }));
    expect(onDisconnect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Confirm Disconnect/i }));
    await waitFor(() => expect(onDisconnect).toHaveBeenCalledWith(false));
  });

  it("lists Account Information and Open Positions cost-basis fields in setup instructions", () => {
    render(
      <IbkrConnectionModal
        open={true}
        status={BASE_STATUS}
        syncing={false}
        onClose={vi.fn()}
        onSaveConnection={vi.fn(async () => ({ ok: true }))}
        onDisconnect={vi.fn(async () => ({ ok: true }))}
        onUploadXml={vi.fn(async () => ({ ok: true }))}
      />
    );

    expect(screen.getByText(/Account Information/i)).toBeInTheDocument();
    expect(screen.getByText(/Valid For IP Address/i)).toBeInTheDocument();
    expect(screen.getByText(/Cost Basis Price/i)).toBeInTheDocument();
    expect(screen.getByText(/Cost Basis Money/i)).toBeInTheDocument();
    expect(screen.getByText(/FIFO Unrealized PNL/i)).toBeInTheDocument();
  });

  it("renders tailored HTTP 403 guidance when test sync fails with IBKR_UPSTREAM_UNAVAILABLE", async () => {
    const onSave = vi.fn(async () => ({
      ok: false,
      code: "IBKR_UPSTREAM_UNAVAILABLE",
      error: "IBKR Flex Web Service returned HTTP 403.",
    }));
    render(
      <IbkrConnectionModal
        open={true}
        status={BASE_STATUS}
        syncing={false}
        onClose={vi.fn()}
        onSaveConnection={onSave}
        onDisconnect={vi.fn(async () => ({ ok: true }))}
        onUploadXml={vi.fn(async () => ({ ok: true }))}
      />
    );

    fireEvent.change(screen.getByPlaceholderText("Paste IBKR Flex Token"), {
      target: { value: "VALID-TOKEN-9999" },
    });
    fireEvent.change(screen.getByPlaceholderText("e.g. 1048291"), {
      target: { value: "1048291" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Test & Connect/i }));

    await waitFor(() => expect(screen.getByRole("alert")).toBeInTheDocument());
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/HTTP 403/i);
    expect(alert).toHaveTextContent(/likely still valid/i);
    expect(alert).toHaveTextContent(/IBKR_UPSTREAM_UNAVAILABLE/i);
  });
});
