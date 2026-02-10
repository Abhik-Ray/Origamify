import { Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"

export const MainApp = () => {
    return <main className="h-screen flex items-center justify-center">
        <Card className="h-fit text-center">
            <CardHeader>
                <CardTitle>Origamify</CardTitle>
                <CardDescription>Fold down on file sizes</CardDescription>
                <CardAction></CardAction>
            </CardHeader>
            <CardContent>
                <p>Content</p>
            </CardContent>
            <CardFooter>
                <div className="text-[0.8rem]">
                    Origamify runs in your local to be free and secure. If it slows down, it's on you buddy
                </div>
            </CardFooter>
        </Card>
    </main>
}