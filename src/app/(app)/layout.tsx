import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { setting } from "@/lib/db";
import { unreadCount } from "@/lib/notify";
import { Sidebar, Topbar, NavScrim } from "@/components/Shell";
import { Drawer } from "@/components/Drawer";
import { TransactionForm } from "@/components/forms/TransactionForm";
import { saveTransaction } from "@/app/actions/finance";
import { streams, categories, clients as allClients, people } from "@/lib/lookups";
import { can } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await getSession();
  if (!user) redirect("/login");
  if (await setting("onboarded", "0") !== "1") redirect("/setup");

  const company = await setting("company_name", "Coeso");
  const demo = await setting("demo_mode", "0") === "1";
  const unread = await unreadCount();

  return (
    <div className="app-shell">
      <Sidebar unread={unread} demo={demo} companyName={company} />
      <NavScrim />
      <div className="main-area">
        <Topbar
          user={{ name: user.name, role: user.role, email: user.email }}
          unread={unread}
          companyName={company}
          quickAdd={
            can(user.role, "manage:revenue") ? (
              <Drawer
                label="New transaction"
                title="Add revenue transaction"
                subtitle="Recorded amounts are converted to the base currency."
                action={saveTransaction}
                submitLabel="Create transaction"
                variant="primary"
              >
                <TransactionForm
                  streams={await streams()}
                  categories={await categories("revenue")}
                  clients={await allClients()}
                  people={await people()}
                />
              </Drawer>
            ) : null
          }
        />
        <main className="page">{children}</main>
      </div>
    </div>
  );
}
