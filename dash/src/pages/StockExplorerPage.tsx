import { StockCacheTable } from "@/components/shared/StockCacheTable";
import { DataBase } from "@carbon/icons-react";
import { Tag } from "@carbon/react";

export default function StockExplorerPage() {
    return (
        <div className="spp-process-screen">
            {/* ── Page Header ── */}
            <div className="spp-process-header">
                <div className="spp-process-header__title-block">
                    <span className="spp-process-header__icon">
                        <DataBase size={20} />
                    </span>
                    <div>
                        <p className="spp-process-header__title">Local Stock Explorer</p>
                        <p className="spp-process-header__subtitle">
                            Real-time shopfloor inventory cache &amp; batch explorer
                        </p>
                    </div>
                </div>
                <div className="spp-process-header__meta">
                    <Tag type="blue">Source: Console Stock Cache</Tag>
                </div>
            </div>

            {/* ── Main Explorer Content ── */}
            <div className="spp-process-body">
                <StockCacheTable />
            </div>
        </div>
    );
}
