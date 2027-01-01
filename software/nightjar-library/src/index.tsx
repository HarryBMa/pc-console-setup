/** Decky Loader entry point of Nightjar Library. */

import { definePlugin } from "@decky/api";
import { FaTv } from "react-icons/fa";
import { Panel } from "./panel";
import { Sync } from "./sync";

export default definePlugin(() => {
  const sync = new Sync();
  sync.start();
  return {
    name: "Nightjar Library",
    titleView: <div>Nightjar Library</div>,
    content: <Panel sync={sync} />,
    icon: <FaTv />,
    onDismount: () => sync.stop(),
  };
});
