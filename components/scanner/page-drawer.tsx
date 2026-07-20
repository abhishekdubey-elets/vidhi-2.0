"use client";

import * as React from "react";
import { ExternalLink, FileText, Link2, MousePointerClick, SquareStack, Type } from "lucide-react";
import type { ScanPage } from "@/lib/api/types";
import { Badge } from "@/components/ui/badge";
import { Dialog, DrawerContent } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatNumber } from "@/lib/format";

/** Full element inventory for one crawled page. */
export function PageDrawer({ page, onClose }: { page: ScanPage | null; onClose: () => void }) {
  return (
    <Dialog open={Boolean(page)} onOpenChange={(open) => !open && onClose()}>
      {page ? (
        <DrawerContent aria-label="Page detail" width="max-w-2xl">
          <div className="border-b border-border px-5 py-4 pr-12">
            <div className="flex items-center gap-2">
              <h2 className="min-w-0 truncate text-sm font-semibold">{page.title || "Untitled page"}</h2>
              {!page.title ? (
                <Badge tone="warning" size="sm">
                  Missing title
                </Badge>
              ) : null}
            </div>
            <a
              href={page.url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-flex items-center gap-1 break-all text-xs text-muted-foreground transition hover:text-primary"
            >
              {page.url}
              <ExternalLink className="size-3 shrink-0" aria-hidden />
            </a>
          </div>

          <div className="grid shrink-0 grid-cols-4 divide-x divide-border border-b border-border">
            <Stat icon={FileText} label="Forms" value={page.forms.length} />
            <Stat icon={MousePointerClick} label="Buttons" value={page.buttons.length} />
            <Stat icon={SquareStack} label="Dropdowns" value={page.dropdowns.length} />
            <Stat icon={Link2} label="Links" value={page.outbound_links.length} />
          </div>

          <Tabs defaultValue="forms" className="flex min-h-0 flex-1 flex-col">
            <TabsList className="shrink-0 px-5">
              <TabsTrigger value="forms" count={page.forms.length}>
                Forms
              </TabsTrigger>
              <TabsTrigger value="controls" count={page.buttons.length + page.dropdowns.length}>
                Controls
              </TabsTrigger>
              <TabsTrigger value="structure" count={page.headings.length}>
                Structure
              </TabsTrigger>
              <TabsTrigger value="links" count={page.outbound_links.length}>
                Links
              </TabsTrigger>
            </TabsList>

            <div className="min-h-0 flex-1 overflow-y-auto p-5">
              <TabsContent value="forms">
                {page.forms.length === 0 ? (
                  <Empty message="No forms were detected on this page." />
                ) : (
                  <div className="space-y-4">
                    {page.forms.map((form, index) => (
                      <div key={`${form.action}-${index}`} className="rounded-lg border border-border">
                        <div className="flex flex-wrap items-center gap-2 border-b border-border bg-surface-2 px-3 py-2.5">
                          <Badge tone="info" size="sm" className="font-mono uppercase">
                            {form.method || "GET"}
                          </Badge>
                          <code className="min-w-0 flex-1 truncate font-mono text-2xs text-muted-foreground">
                            {form.action || "(same page)"}
                          </code>
                          <span className="text-2xs text-subtle-foreground">
                            {form.inputs.length} {form.inputs.length === 1 ? "field" : "fields"}
                          </span>
                        </div>

                        {form.inputs.length > 0 ? (
                          <ul className="divide-y divide-border">
                            {form.inputs.map((input, inputIndex) => (
                              <li
                                key={`${input.name}-${inputIndex}`}
                                className="flex items-center gap-3 px-3 py-2"
                              >
                                <Badge tone="neutral" size="sm" className="w-20 justify-center font-mono">
                                  {input.type || input.tag}
                                </Badge>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-xs font-medium">
                                    {input.label || input.name || "(unnamed)"}
                                  </p>
                                  {input.name && input.label ? (
                                    <p className="truncate font-mono text-2xs text-subtle-foreground">
                                      {input.name}
                                    </p>
                                  ) : null}
                                </div>
                                {input.required ? (
                                  <Badge tone="warning" size="sm">
                                    Required
                                  </Badge>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        ) : null}

                        {form.dropdowns.length > 0 || form.buttons.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5 border-t border-border px-3 py-2.5">
                            {form.dropdowns.map((dropdown, dropdownIndex) => (
                              <Badge key={`${dropdown.name}-${dropdownIndex}`} tone="accent" size="sm">
                                <SquareStack className="size-3" aria-hidden />
                                {dropdown.label || dropdown.name || "select"}
                              </Badge>
                            ))}
                            {form.buttons.map((button, buttonIndex) => (
                              <Badge key={`${button.name}-${buttonIndex}`} tone="neutral" size="sm">
                                {button.text || button.name || button.type}
                              </Badge>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="controls" className="space-y-5">
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                    Buttons
                  </h3>
                  {page.buttons.length === 0 ? (
                    <Empty message="No buttons were detected." />
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {page.buttons.map((button, index) => (
                        <Badge key={`${button.name}-${index}`} tone="neutral" size="pill">
                          <MousePointerClick className="size-3" aria-hidden />
                          {button.text || button.name || button.type || "button"}
                        </Badge>
                      ))}
                    </div>
                  )}
                </section>

                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-subtle-foreground">
                    Dropdowns
                  </h3>
                  {page.dropdowns.length === 0 ? (
                    <Empty message="No dropdowns were detected." />
                  ) : (
                    <ul className="divide-y divide-border rounded-lg border border-border">
                      {page.dropdowns.map((dropdown, index) => (
                        <li
                          key={`${dropdown.name}-${index}`}
                          className="flex items-center justify-between gap-3 px-3 py-2"
                        >
                          <span className="min-w-0 truncate text-xs">
                            {dropdown.label || dropdown.name || "(unnamed)"}
                          </span>
                          {dropdown.required ? (
                            <Badge tone="warning" size="sm">
                              Required
                            </Badge>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </TabsContent>

              <TabsContent value="structure">
                {page.headings.length === 0 ? (
                  <Empty message="No headings were extracted from this page." />
                ) : (
                  <ol className="space-y-1.5">
                    {page.headings.map((heading, index) => (
                      <li key={`${heading}-${index}`} className="flex items-start gap-2.5">
                        <Type className="mt-0.5 size-3 shrink-0 text-subtle-foreground" aria-hidden />
                        <span className="text-xs leading-5">{heading}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </TabsContent>

              <TabsContent value="links">
                {page.outbound_links.length === 0 ? (
                  <Empty message="No outbound links were recorded." />
                ) : (
                  <ul className="space-y-1">
                    {page.outbound_links.map((link, index) => (
                      <li key={`${link}-${index}`}>
                        <a
                          href={link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-2 rounded px-2 py-1.5 text-2xs text-muted-foreground transition hover:bg-surface-2 hover:text-primary"
                        >
                          <Link2 className="size-3 shrink-0" aria-hidden />
                          <span className="min-w-0 flex-1 truncate">{link}</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </TabsContent>
            </div>
          </Tabs>
        </DrawerContent>
      ) : null}
    </Dialog>
  );
}

function Stat({
  icon: Icon,
  label,
  value
}: {
  icon: React.ElementType;
  label: string;
  value: number;
}) {
  return (
    <div className="px-3 py-3 text-center">
      <Icon className="mx-auto size-3.5 text-subtle-foreground" aria-hidden />
      <p className="mt-1 text-base font-semibold tabular">{formatNumber(value)}</p>
      <p className="text-2xs text-subtle-foreground">{label}</p>
    </div>
  );
}

function Empty({ message }: { message: string }) {
  return (
    <p className="rounded-lg border border-dashed border-border bg-surface-2 px-4 py-6 text-center text-xs text-muted-foreground">
      {message}
    </p>
  );
}
