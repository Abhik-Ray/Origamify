import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useState } from "react";

function formatBytes(bytes: number, decimals: number = 2) {
  if (!+bytes) return "0 Bytes";

  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = [
    "Bytes",
    "KiB",
    "MiB",
    "GiB",
    "TiB",
    "PiB",
    "EiB",
    "ZiB",
    "YiB",
  ];

  const i = Math.floor(Math.log(bytes) / Math.log(k));

  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
}

export const MainApp = () => {
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  return (
    <main className="h-screen flex items-center justify-center">
      <Card className="h-fit text-center">
        <CardHeader>
          <CardTitle>Origamify</CardTitle>
          <CardDescription>Fold down on file sizes</CardDescription>
        </CardHeader>
        <CardContent>
          <Input
            type="file"
            multiple
            className="items-center"
            onChange={(files) => {
              const fileList = files.target.files;
              if (fileList) {
                setUploadedFiles(Array.from(fileList));
              }
            }}
          />
          <div className="flex flex-col gap-4 my-4 overflow-y-scroll h-50 bg-black/20 rounded-md">
            {uploadedFiles.map((file) => (
              <div className="text-left flex-row bg-white/10 p-5 rounded-xl justify-around">
                <div>{file.name}</div>
                <div>{formatBytes(file.size)}</div>
              </div>
            ))}
          </div>
        </CardContent>
        <CardFooter className="flex flex-col gap-2">
          <Button className={''}>Origamify</Button>
          <div className="text-[0.8rem]">
            Origamify runs in your local being free and secure. If it slows
            down, it's on your system buddy.
          </div>
        </CardFooter>
      </Card>
    </main>
  );
};
