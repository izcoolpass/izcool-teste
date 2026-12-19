import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { InboxList } from "@/modules/notifications/ui/inbox-list";

const item = (over: object) => ({ id: "1", kind: "counter_photo_refused", title: "T", body: "B", link: "/instituicao/membros/abc", read: true, createdAt: "2026-12-17T12:00:00Z", timeZone: "America/Sao_Paulo", schoolName: null, ...over });

describe("InboxList", () => {
  it("opens the person's page from a photo refusal only (D178); other kinds keep no link", () => {
    render(<InboxList markRead={vi.fn()} items={[item({}), item({ id: "2", kind: "photo_approved", link: "/carteirinha/foto" })]} />);
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/instituicao/membros/abc"]);
  });
});
