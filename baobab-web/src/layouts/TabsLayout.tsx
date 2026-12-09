import { Outlet, useLocation } from "react-router-dom";
import { BottomNav } from "../components/BottomNav";

export function TabsLayout() {
  const { pathname } = useLocation();
  // Sur ordinateur (lg = 1024 px et plus) : menu à gauche, l'arbre prend toute la largeur,
  // les autres pages restent dans une colonne centrée plus large. Sur téléphone : rien ne change.
  const isTree = pathname.startsWith("/tree");
  return (
    <div className="relative mx-auto min-h-dvh max-w-md bg-background pb-[calc(7.25rem+env(safe-area-inset-bottom,0px))] lg:mx-0 lg:max-w-none lg:pb-0 lg:pl-60">
      <div className={isTree ? "" : "lg:mx-auto lg:max-w-4xl lg:px-6"}>
        <Outlet />
      </div>
      <BottomNav />
    </div>
  );
}
