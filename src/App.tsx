import { MainApp } from "@/app/index";
import { ThemeProvider } from "./components/theme-provider";

export function App() {
return <ThemeProvider defaultTheme="system" storageKey="origamify-theme">
    <MainApp/>
</ThemeProvider>;
}

export default App;