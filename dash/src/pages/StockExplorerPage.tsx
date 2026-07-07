import { StockCacheTable } from "@/components/shared/StockCacheTable";
import { DataBase } from "@carbon/icons-react";
import { Tag } from "@carbon/react";

export default function StockExplorerPage() {
    return (
        <div className="h-full flex flex-col overflow-hidden bg-background">
            {/* ── Page Header ── */}
            <div className="bg-card border-b border-slate-200 px-4 py-2.5 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                    <div className="bg-primary text-primary-foreground p-1.5 rounded-sm">
                        <DataBase className="w-5 h-5" />
                    </div>
                    <div>
                        <h1 className="text-sm font-semibold leading-tight text-slate-900">
                            Local Stock Explorer
                        </h1>
                        <p className="text-[10px] text-slate-400 font-semibold leading-none mt-1">
                            Real-time shopfloor inventory cache & batch explorer
                        </p>
                    </div>
                </div>
                <Tag
                    type="blue"
                    className="h-5 text-[9px] font-bold uppercase tracking-wider"
                >
                    Source: Console Stock Cache
                </Tag>
            </div>

            {/* ── Main Explorer Content ── */}
            <div className="flex-1 p-4 min-h-0 overflow-hidden bg-slate-50/50">
                <StockCacheTable />
            </div>
        </div>
    );
}
