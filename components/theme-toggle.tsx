"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function ThemeToggle() {
  const { setTheme } = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-9 w-9">
          <Sun className="size-5 rotate-0 scale-100 opacity-100 transition-[transform,opacity] duration-[var(--motion-duration-content)] ease-[var(--motion-ease-out)] dark:-rotate-90 dark:scale-95 dark:opacity-0 motion-reduce:rotate-0" />
          <Moon className="absolute size-5 rotate-90 scale-95 opacity-0 transition-[transform,opacity] duration-[var(--motion-duration-content)] ease-[var(--motion-ease-out)] dark:rotate-0 dark:scale-100 dark:opacity-100 motion-reduce:rotate-0" />
          <span className="sr-only">Toggle theme</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => setTheme("light")}>
          Light
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("dark")}>
          Dark
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => setTheme("system")}>
          System
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
