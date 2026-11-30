import { connection } from "next/server";
import { PageHeading } from "@/components/page-heading";
import { StaffStockCountView } from "@/components/staff-stock-count-view";
import { StockPurchaseBatchView } from "@/components/stock-purchase-batch-view";
import type { PurchaseCatalogProduct } from "@/app/actions/stock-purchase-batch";
import type { Account } from "@/lib/accounting";
import { ownerContext, todayInJakarta } from "@/lib/supabase/workspace";

export default async function StaffStockPage() {
  await connection();
  const context = await ownerContext();
  if (context.status !== "ok" || context.role !== "manager")
    return <p role="alert" className="rounded-xl border border-border bg-card p-6 text-sm">Halaman input stok hanya untuk pengelola usaha.</p>;
  const [catalog, accounts] = await Promise.all([
    context.supabase.rpc("get_purchase_catalog", {
      p_business_id: context.business.id, p_query: "",
    }),
    context.supabase.from("accounting_accounts").select("code,name,class,role,normal,active")
      .eq("business_id", context.business.id).order("code"),
  ]);
  const catalogData = catalog.data as { bookDate?: string | null; products?: PurchaseCatalogProduct[] } | null;
  const bookDate = catalogData?.bookDate;
  if (catalog.error || accounts.error || !bookDate)
    return <p role="alert" className="rounded-xl border border-border bg-card p-6 text-sm">Pemilik perlu mengaktifkan persediaan sebelum pengelola dapat menginput stok.</p>;
  const today = todayInJakarta();
  return <>
    <PageHeading eyebrow={`Kegiatan usaha · ${context.business.name}`} title="Input stok"
      description="Catat pembelian yang langsung dibayar dan hasil hitung stok fisik. Semua perubahan membentuk jurnal dengan identitas pengelola; laporan nilai dan pengaturan tetap hanya untuk pemilik." />
    <div className="grid gap-5 xl:grid-cols-2">
      <StockPurchaseBatchView bookDate={bookDate} today={today}
        accounts={(accounts.data ?? []) as Account[]} recentPurchases={[]}
        purchasePage={1} hasMorePurchases={false} productPage={1}
        selectedProductId="" role="manager" initialProducts={catalogData?.products ?? []}
        catalogComplete={(catalogData?.products?.length ?? 30) < 30} />
      <StaffStockCountView bookDate={bookDate} today={today}
        accounts={(accounts.data ?? []) as Account[]}
        initialProducts={catalogData?.products ?? []}
        catalogComplete={(catalogData?.products?.length ?? 30) < 30} />
    </div>
  </>;
}
